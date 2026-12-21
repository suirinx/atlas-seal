package app.atlasseal.travel;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Manual, user-initiated GitHub Releases update checker and SHA-256 verified APK downloader.
 * Zero background polling: network calls occur ONLY when the user explicitly clicks Check or Download.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final int MAX_WORKER_THREADS = 2;
    private static final String UPDATES_CACHE_SUBDIR = "AtlasSeal/updates";
    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";

    private final ExecutorService executor = Executors.newFixedThreadPool(
        MAX_WORKER_THREADS,
        runnable -> {
            Thread thread = new Thread(runnable, "AtlasSeal-AppUpdater");
            thread.setDaemon(true);
            return thread;
        }
    );

    private final AtomicReference<UpdateHttpClient.DownloadCancelHandle> activeDownload =
        new AtomicReference<>(null);

    @Override
    protected void handleOnDestroy() {
        UpdateHttpClient.DownloadCancelHandle handle = activeDownload.getAndSet(null);
        if (handle != null) {
            handle.cancel();
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    private String resolveVersionName() {
        Context ctx = getContext();
        if (ctx == null) return "1.0.1";
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0.1";
        } catch (PackageManager.NameNotFoundException ex) {
            return "1.0.1";
        }
    }

    private long resolveVersionCode() {
        Context ctx = getContext();
        if (ctx == null) return 0L;
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (PackageManager.NameNotFoundException ex) {
            return 0L;
        }
    }

    private File getUpdatesDir(Context ctx) {
        return new File(ctx.getCacheDir(), UPDATES_CACHE_SUBDIR);
    }

    private void pruneUpdatesDir(File updatesDir) {
        if (!updatesDir.isDirectory()) return;
        File[] children = updatesDir.listFiles();
        if (children == null) return;
        for (File f : children) {
            if (f.isFile()) {
                // Best-effort cleanup of previous update APKs or interrupted partial files
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private boolean canRequestPackageInstalls(Context ctx) {
        return ctx.getPackageManager().canRequestPackageInstalls();
    }

    private String extractSha256SumsUrl(String releaseJsonRaw) {
        try {
            JSONObject root = new JSONObject(releaseJsonRaw);
            JSONArray assets = root.optJSONArray("assets");
            if (assets == null) return null;
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset == null) continue;
                String name = asset.optString("name", "");
                String url = asset.optString("browser_download_url", "");
                if ("SHA256SUMS.txt".equals(name) && !url.isEmpty()) {
                    UpdateHostGuard.validateInitialDownloadUrl(url);
                    return url;
                }
            }
        } catch (JSONException | UpdateHostGuard.UpdateUrlRejectedException ignored) {
            return null;
        }
        return null;
    }

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        JSObject result = new JSObject();
        result.put("versionName", resolveVersionName());
        result.put("versionCode", resolveVersionCode());
        call.resolve(result);
    }

    @PluginMethod
    public void checkLatestRelease(PluginCall call) {
        final String versionName = resolveVersionName();
        final String userAgent = "AtlasSeal/" + versionName + " (Android " + Build.VERSION.RELEASE + ")";

        try {
            executor.execute(() -> {
                try {
                    String releaseJson = UpdateHttpClient.fetchText(
                        UpdateHostGuard.LATEST_RELEASE_API_URL,
                        true,
                        UpdateHttpClient.MAX_METADATA_BYTES,
                        userAgent,
                        "application/vnd.github+json"
                    );

                    String sha256SumsText = "";
                    String sumsUrl = extractSha256SumsUrl(releaseJson);
                    if (sumsUrl != null) {
                        try {
                            sha256SumsText = UpdateHttpClient.fetchText(
                                sumsUrl,
                                false,
                                UpdateHttpClient.MAX_SHA256SUMS_BYTES,
                                userAgent,
                                "text/plain, application/octet-stream"
                            );
                        } catch (IOException | UpdateHostGuard.UpdateUrlRejectedException ignored) {
                            sha256SumsText = "";
                        }
                    }

                    JSObject res = new JSObject();
                    res.put("versionName", versionName);
                    res.put("releaseJson", releaseJson);
                    res.put("sha256SumsText", sha256SumsText);
                    call.resolve(res);
                } catch (UpdateHttpClient.RateLimitException ex) {
                    call.reject(ex.getMessage(), "UPDATE_RATE_LIMITED");
                } catch (UpdateHostGuard.UpdateUrlRejectedException ex) {
                    call.reject(ex.getMessage(), "UPDATE_URL_REJECTED");
                } catch (IOException ex) {
                    call.reject(ex.getMessage() != null ? ex.getMessage() : "UPDATE_IO_ERROR", "UPDATE_IO_ERROR", ex);
                } catch (RuntimeException ex) {
                    call.reject(
                        ex.getMessage() != null ? ex.getMessage() : "UPDATE_UNEXPECTED_ERROR",
                        "UPDATE_UNEXPECTED_ERROR",
                        ex
                    );
                }
            });
        } catch (RejectedExecutionException ex) {
            call.reject("Updater shutting down", "UPDATE_CANCELED", ex);
        }
    }

    @PluginMethod
    public void downloadVerifiedApk(PluginCall call) {
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable", "UPDATE_NO_CONTEXT");
            return;
        }

        final String rawName = call.getString("assetName");
        final String rawUrl = call.getString("downloadUrl");
        final String rawSha = call.getString("expectedSha256");

        final String safeName;
        final String expectedSha;
        try {
            safeName = UpdateHostGuard.validateApkFilename(rawName);
            UpdateHostGuard.validateInitialDownloadUrl(rawUrl);
            expectedSha = UpdateHostGuard.validateSha256Hex(rawSha);
        } catch (UpdateHostGuard.UpdateUrlRejectedException ex) {
            call.reject(ex.getMessage(), "UPDATE_URL_REJECTED");
            return;
        }

        final UpdateHttpClient.DownloadCancelHandle handle = new UpdateHttpClient.DownloadCancelHandle();
        if (!activeDownload.compareAndSet(null, handle)) {
            call.reject("UPDATE_DOWNLOAD_IN_PROGRESS", "UPDATE_DOWNLOAD_IN_PROGRESS");
            return;
        }

        final String versionName = resolveVersionName();
        final String userAgent = "AtlasSeal/" + versionName + " (Android " + Build.VERSION.RELEASE + ")";
        final File updatesDir = getUpdatesDir(ctx);
        final File targetFile = new File(updatesDir, safeName);

        try {
            executor.execute(() -> {
                try {
                    pruneUpdatesDir(updatesDir);
                    UpdateHttpClient.VerifiedDownload dl = UpdateHttpClient.downloadAndVerifyFile(
                        rawUrl,
                        targetFile,
                        expectedSha,
                        UpdateHttpClient.MAX_APK_BYTES,
                        userAgent,
                        handle,
                        (received, total, phase) -> {
                            int percent = total > 0 ? (int) Math.min(100L, (received * 100L) / total) : 0;
                            JSObject evt = new JSObject();
                            evt.put("assetName", safeName);
                            evt.put("receivedBytes", received);
                            evt.put("totalBytes", total);
                            evt.put("percent", "done".equals(phase) ? 100 : percent);
                            evt.put("phase", phase);
                            notifyListeners("updateProgress", evt);
                        }
                    );

                    JSObject res = new JSObject();
                    res.put("assetName", safeName);
                    res.put("bytes", dl.getBytes());
                    res.put("sha256", dl.getSha256());
                    res.put("verified", true);
                    res.put("canInstallDirectly", canRequestPackageInstalls(ctx));
                    call.resolve(res);
                } catch (UpdateHttpClient.DownloadCanceledException ex) {
                    call.reject("UPDATE_CANCELED", "UPDATE_CANCELED");
                } catch (UpdateHttpClient.Sha256MismatchException ex) {
                    call.reject("UPDATE_SHA256_MISMATCH", "UPDATE_SHA256_MISMATCH");
                } catch (UpdateHttpClient.RateLimitException ex) {
                    call.reject(ex.getMessage(), "UPDATE_RATE_LIMITED");
                } catch (UpdateHostGuard.UpdateUrlRejectedException ex) {
                    call.reject(ex.getMessage(), "UPDATE_URL_REJECTED");
                } catch (IOException ex) {
                    call.reject(ex.getMessage() != null ? ex.getMessage() : "UPDATE_IO_ERROR", "UPDATE_IO_ERROR", ex);
                } catch (RuntimeException ex) {
                    call.reject(
                        ex.getMessage() != null ? ex.getMessage() : "UPDATE_UNEXPECTED_ERROR",
                        "UPDATE_UNEXPECTED_ERROR",
                        ex
                    );
                } finally {
                    activeDownload.compareAndSet(handle, null);
                }
            });
        } catch (RejectedExecutionException ex) {
            activeDownload.compareAndSet(handle, null);
            call.reject("Updater shutting down", "UPDATE_CANCELED", ex);
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        UpdateHttpClient.DownloadCancelHandle handle = activeDownload.get();
        if (handle != null) {
            handle.cancel();
        }
        JSObject res = new JSObject();
        res.put("canceled", handle != null);
        call.resolve(res);
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        final String safeName;
        try {
            safeName = UpdateHostGuard.validateApkFilename(call.getString("assetName"));
        } catch (UpdateHostGuard.UpdateUrlRejectedException ex) {
            call.reject(ex.getMessage(), "UPDATE_INVALID_ARG");
            return;
        }

        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable", "UPDATE_NO_CONTEXT");
            return;
        }

        File updatesDir = getUpdatesDir(ctx);
        File apkFile = new File(updatesDir, safeName);
        try {
            String dirCanon = updatesDir.getCanonicalPath();
            String fileCanon = apkFile.getCanonicalPath();
            if (!fileCanon.startsWith(dirCanon + File.separator) || !apkFile.isFile()) {
                call.reject("Verified APK file not found", "UPDATE_APK_NOT_FOUND");
                return;
            }
        } catch (IOException ex) {
            call.reject("Failed to resolve APK path", "UPDATE_IO_ERROR", ex);
            return;
        }

        if (!canRequestPackageInstalls(ctx)) {
            Intent permIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + ctx.getPackageName())
            );
            permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                ctx.startActivity(permIntent);
            } catch (ActivityNotFoundException ignored) {
                // Fall through; UI explains how to allow unknown-source installs
            }
            JSObject res = new JSObject();
            res.put("status", "needs_permission");
            call.resolve(res);
            return;
        }

        Uri apkUri = FileProvider.getUriForFile(
            ctx,
            ctx.getPackageName() + ".fileprovider",
            apkFile
        );

        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(apkUri, APK_MIME_TYPE);
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

        try {
            ctx.startActivity(installIntent);
            JSObject res = new JSObject();
            res.put("status", "launched");
            call.resolve(res);
        } catch (ActivityNotFoundException ex) {
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(APK_MIME_TYPE);
            shareIntent.putExtra(Intent.EXTRA_STREAM, apkUri);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            Intent chooser = Intent.createChooser(shareIntent, safeName);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                ctx.startActivity(chooser);
                JSObject res = new JSObject();
                res.put("status", "shared");
                call.resolve(res);
            } catch (ActivityNotFoundException shareEx) {
                call.reject("No package installer or file app available", "UPDATE_NO_INSTALLER", shareEx);
            }
        }
    }

    @PluginMethod
    public void openReleasePage(PluginCall call) {
        final String rawUrl = call.getString("url");
        final String safeUrl;
        try {
            safeUrl = UpdateHostGuard.validateReleasePageUrl(rawUrl).toString();
        } catch (UpdateHostGuard.UpdateUrlRejectedException ex) {
            call.reject(ex.getMessage(), "UPDATE_URL_REJECTED");
            return;
        }

        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable", "UPDATE_NO_CONTEXT");
            return;
        }

        Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(safeUrl));
        browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(browserIntent);
            call.resolve();
        } catch (ActivityNotFoundException ex) {
            call.reject("No browser available to open release page", "UPDATE_NO_BROWSER", ex);
        }
    }
}
