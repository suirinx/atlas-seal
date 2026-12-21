package app.atlasseal.travel;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private static final int COLOR_NOCTURNE_BG = Color.parseColor("#0B1020");
    private static final int COLOR_PARCHMENT_BG = Color.parseColor("#F7F2E8");

    private boolean isLightTheme = false;
    private int safeTopDp = 0;
    private int safeRightDp = 0;
    private int safeBottomDp = 0;
    private int safeLeftDp = 0;
    private WebViewListener insetsWebViewListener;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ActiveSessionLocationPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(LanTransferPlugin.class);
        registerPlugin(SystemAppearancePlugin.class);
        super.onCreate(savedInstanceState);

        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(Color.TRANSPARENT),
            SystemBarStyle.dark(Color.TRANSPARENT)
        );
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }

        applySystemAppearance(false);
        setupEdgeToEdgeInsets();
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applySystemAppearance(isLightTheme);
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    public void applySystemAppearance(boolean lightTheme) {
        isLightTheme = lightTheme;
        Window window = getWindow();
        if (window == null) {
            return;
        }
        View decorView = window.getDecorView();
        int bgColor = lightTheme ? COLOR_PARCHMENT_BG : COLOR_NOCTURNE_BG;
        decorView.setBackgroundColor(bgColor);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(bgColor);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        controller.setAppearanceLightStatusBars(lightTheme);
        controller.setAppearanceLightNavigationBars(lightTheme);
    }

    private void setupEdgeToEdgeInsets() {
        View contentView = findViewById(android.R.id.content);
        if (contentView == null) {
            return;
        }

        ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
            Insets systemBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());

            // Keep WebView full-bleed edge-to-edge behind transparent status & gesture bars;
            // only apply bottom padding when the IME soft keyboard is visible.
            view.setPadding(0, 0, 0, imeVisible ? ime.bottom : 0);

            float density = getResources().getDisplayMetrics().density;
            if (density <= 0f) {
                density = 1f;
            }
            safeTopDp = (int) Math.ceil(systemBars.top / density);
            safeRightDp = (int) Math.ceil(systemBars.right / density);
            safeBottomDp = imeVisible ? 0 : (int) Math.ceil(systemBars.bottom / density);
            safeLeftDp = (int) Math.ceil(systemBars.left / density);

            injectSafeAreaCss();

            // Zero out system bar insets passed down to Chromium so WebView >= 140 never
            // double-applies env(safe-area-inset-*) on top of our --safe-* CSS properties.
            return new WindowInsetsCompat.Builder(windowInsets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    Insets.NONE
                )
                .build();
        });

        if (getBridge() != null && insetsWebViewListener == null) {
            insetsWebViewListener = new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    super.onPageCommitVisible(view, url);
                    injectSafeAreaCss();
                }

                @Override
                public void onPageLoaded(WebView webView) {
                    super.onPageLoaded(webView);
                    injectSafeAreaCss();
                }
            };
            getBridge().addWebViewListener(insetsWebViewListener);
        }

        ViewCompat.requestApplyInsets(contentView);
    }

    private void injectSafeAreaCss() {
        if (getBridge() == null) {
            return;
        }
        final int top = safeTopDp;
        final int right = safeRightDp;
        final int bottom = safeBottomDp;
        final int left = safeLeftDp;
        getBridge().executeOnMainThread(() -> {
            if (getBridge() == null || getBridge().getWebView() == null) {
                return;
            }
            String js = String.format(
                Locale.US,
                "(function(){var s=document.documentElement&&document.documentElement.style;if(!s)return;"
                    + "s.setProperty('--safe-top','%dpx');"
                    + "s.setProperty('--safe-right','%dpx');"
                    + "s.setProperty('--safe-bottom','%dpx');"
                    + "s.setProperty('--safe-left','%dpx');"
                    + "s.setProperty('--safe-area-inset-top','%dpx');"
                    + "s.setProperty('--safe-area-inset-right','%dpx');"
                    + "s.setProperty('--safe-area-inset-bottom','%dpx');"
                    + "s.setProperty('--safe-area-inset-left','%dpx');"
                    + "})();",
                top, right, bottom, left, top, right, bottom, left
            );
            getBridge().getWebView().evaluateJavascript(js, null);
        });
    }
}
