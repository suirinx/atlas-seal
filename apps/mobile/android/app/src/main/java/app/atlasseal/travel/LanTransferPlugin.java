package app.atlasseal.travel;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Capacitor 8 plugin for same-Wi-Fi LAN transfer (.sealpack pull/push) against
 * strictly validated RFC1918/loopback HTTP peers while keeping global HTTPS-only
 * NetworkSecurityConfig enforced for all other traffic.
 */
@CapacitorPlugin(name = "LanTransfer")
public class LanTransferPlugin extends Plugin {

    private static final int MAX_WORKER_THREADS = 2;
    // ~153.75 MiB decoded upper bound, matching the 150 MiB LAN upload cap with base64 overhead.
    private static final int MAX_REQUEST_BASE64_CHARS = 205 * 1024 * 1024;

    private final ExecutorService executor = Executors.newFixedThreadPool(
        MAX_WORKER_THREADS,
        runnable -> {
            Thread thread = new Thread(runnable, "AtlasSeal-LanTransfer");
            thread.setDaemon(true);
            return thread;
        }
    );

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url");
        final String method = call.getString("method", "GET");
        final String dataBase64 = call.getString("dataBase64");
        final Integer timeoutArg = call.getInt("timeoutMs", LanHttpClient.DEFAULT_TIMEOUT_MS);
        final int timeoutMs = timeoutArg != null ? timeoutArg : LanHttpClient.DEFAULT_TIMEOUT_MS;

        final Map<String, String> headers = new LinkedHashMap<>();
        JSObject headersObj = call.getObject("headers");
        if (headersObj != null) {
            Iterator<String> keys = headersObj.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                String value = headersObj.getString(key);
                if (value != null) {
                    headers.put(key, value);
                }
            }
        }

        // Validate host/method synchronously so rejections fail fast with LAN_HOST_REJECTED.
        try {
            LanHostGuard.parseAndValidate(url);
            LanHostGuard.validateMethod(method);
            for (Map.Entry<String, String> entry : headers.entrySet()) {
                LanHostGuard.validateHeaderEntry(entry.getKey().trim(), entry.getValue());
            }
        } catch (LanHostGuard.LanHostRejectedException ex) {
            call.reject(ex.getMessage(), "LAN_HOST_REJECTED");
            return;
        }

        final byte[] bodyBytes;
        if (dataBase64 != null && !dataBase64.isEmpty()) {
            if (dataBase64.length() > MAX_REQUEST_BASE64_CHARS) {
                call.reject("LAN upload payload exceeds maximum permitted size", "PAYLOAD_TOO_LARGE");
                return;
            }
            try {
                bodyBytes = Base64.decode(dataBase64, Base64.DEFAULT);
            } catch (IllegalArgumentException ex) {
                call.reject("Invalid base64 payload", "INVALID_PAYLOAD", ex);
                return;
            }
        } else {
            bodyBytes = new byte[0];
        }

        executor.execute(() -> {
            try {
                LanHttpClient.LanHttpResponse resp = LanHttpClient.execute(
                    url,
                    method,
                    headers,
                    bodyBytes,
                    timeoutMs
                );
                JSObject respHeaders = new JSObject();
                for (Map.Entry<String, String> entry : resp.getHeaders().entrySet()) {
                    respHeaders.put(entry.getKey(), entry.getValue());
                }
                JSObject result = new JSObject();
                result.put("status", resp.getStatus());
                result.put("headers", respHeaders);
                result.put("dataBase64", Base64.encodeToString(resp.getBody(), Base64.NO_WRAP));
                call.resolve(result);
            } catch (LanHostGuard.LanHostRejectedException ex) {
                call.reject(ex.getMessage(), "LAN_HOST_REJECTED");
            } catch (IOException ex) {
                call.reject("LAN transfer I/O error: " + ex.getMessage(), "LAN_IO_ERROR", ex);
            }
        });
    }
}
