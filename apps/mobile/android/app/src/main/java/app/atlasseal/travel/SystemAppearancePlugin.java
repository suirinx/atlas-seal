package app.atlasseal.travel;

import android.app.Activity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Synchronizes Android transparent edge-to-edge status/navigation bar icon appearance
 * and window surface color with AtlasSeal's active Nocturne (dark) or Parchment (light) theme.
 */
@CapacitorPlugin(name = "SystemAppearance")
public class SystemAppearancePlugin extends Plugin {

    @PluginMethod
    public void setStyle(final PluginCall call) {
        final String theme = call.getString("theme");
        final String style = call.getString("style");
        final boolean isLight =
            "parchment".equalsIgnoreCase(theme)
                || "light".equalsIgnoreCase(theme)
                || "LIGHT".equalsIgnoreCase(style);

        getBridge().executeOnMainThread(() -> {
            Activity activity = getActivity();
            if (activity instanceof MainActivity) {
                ((MainActivity) activity).applySystemAppearance(isLight);
            }
            call.resolve();
        });
    }
}
