package app.atlasseal.travel;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Capacitor 8 plugin exposing on-demand active-session GPS recording.
 *
 * Methods:
 *   - startSession({ sessionId? })  -> { phase, sessionId, pointCount }
 *   - pauseSession()                -> { phase, sessionId, pointCount }
 *   - resumeSession()               -> { phase, sessionId, pointCount }
 *   - stopSession()                 -> { phase, sessionId, pointCount }
 *   - getState()                    -> { phase, sessionId, pointCount }
 *
 * Events:
 *   - locationPoint: { lat, lng, alt?, accuracy?, speed?, bearing?, ts, provider, sessionId }
 *   - sessionState:  { phase, sessionId, pointCount }
 */
@CapacitorPlugin(
    name = "ActiveSessionLocation",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "notifications",
            strings = { "android.permission.POST_NOTIFICATIONS" }
        )
    }
)
public class ActiveSessionLocationPlugin extends Plugin implements LocationSessionBridge.Listener {

    private static final String EVENT_LOCATION_POINT = "locationPoint";
    private static final String EVENT_SESSION_STATE = "sessionState";

    @Override
    public void load() {
        super.load();
        LocationSessionBridge.addListener(this);
    }

    @Override
    protected void handleOnDestroy() {
        LocationSessionBridge.removeListener(this);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void startSession(PluginCall call) {
        if (!hasLocationPermission()) {
            requestSessionPermissions(call, "onStartSessionPermissionsResult");
            return;
        }
        launchSession(call, false);
    }

    @PluginMethod
    public void resumeSession(PluginCall call) {
        if (!hasLocationPermission()) {
            requestSessionPermissions(call, "onResumeSessionPermissionsResult");
            return;
        }
        launchSession(call, true);
    }

    @PluginMethod
    public void pauseSession(PluginCall call) {
        LocationSessionBridge.SessionState state = LocationSessionBridge.pauseSession();
        stopForegroundLocationService(true);
        call.resolve(stateToJs(state));
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        LocationSessionBridge.SessionState state = LocationSessionBridge.stopSession();
        stopForegroundLocationService(false);
        call.resolve(stateToJs(state));
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(stateToJs(LocationSessionBridge.getState()));
    }

    @PermissionCallback
    private void onStartSessionPermissionsResult(PluginCall call) {
        if (!hasLocationPermission()) {
            call.reject("Location permission denied", "LOCATION_PERMISSION_DENIED");
            return;
        }
        launchSession(call, false);
    }

    @PermissionCallback
    private void onResumeSessionPermissionsResult(PluginCall call) {
        if (!hasLocationPermission()) {
            call.reject("Location permission denied", "LOCATION_PERMISSION_DENIED");
            return;
        }
        launchSession(call, true);
    }

    private boolean hasLocationPermission() {
        return getPermissionState("location") == PermissionState.GRANTED;
    }

    private void requestSessionPermissions(PluginCall call, String callbackName) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAliases(new String[] { "location", "notifications" }, call, callbackName);
        } else {
            requestPermissionForAlias("location", call, callbackName);
        }
    }

    private void launchSession(PluginCall call, boolean resume) {
        Context context = getContext();
        LocationSessionBridge.SessionState state = resume
            ? LocationSessionBridge.resumeSession()
            : LocationSessionBridge.startSession(call.getString("sessionId"));
        try {
            Intent intent = LocationForegroundService.startIntent(context, resume);
            ContextCompat.startForegroundService(context, intent);
            call.resolve(stateToJs(state));
        } catch (RuntimeException ex) {
            LocationSessionBridge.stopSession();
            call.reject("Failed to start active-session location service: " + ex.getMessage(), "SERVICE_START_FAILED", ex);
        }
    }

    private void stopForegroundLocationService(boolean pauseOnly) {
        Context context = getContext();
        Intent stopIntent = LocationForegroundService.stopIntent(context, pauseOnly);
        context.stopService(stopIntent);
    }

    @Override
    public void onLocationPoint(@NonNull LocationSessionBridge.LocationPoint point) {
        JSObject payload = new JSObject();
        payload.put("lat", point.getLat());
        payload.put("lng", point.getLng());
        if (point.getAlt() != null) {
            payload.put("alt", point.getAlt());
        }
        if (point.getAccuracy() != null) {
            payload.put("accuracy", point.getAccuracy());
        }
        if (point.getSpeed() != null) {
            payload.put("speed", point.getSpeed());
        }
        if (point.getBearing() != null) {
            payload.put("bearing", point.getBearing());
        }
        payload.put("ts", point.getTs());
        payload.put("provider", point.getProvider());
        payload.put("sessionId", point.getSessionId());
        notifyListeners(EVENT_LOCATION_POINT, payload);
    }

    @Override
    public void onSessionStateChanged(@NonNull LocationSessionBridge.SessionState state) {
        notifyListeners(EVENT_SESSION_STATE, stateToJs(state));
    }

    private JSObject stateToJs(LocationSessionBridge.SessionState state) {
        JSObject obj = new JSObject();
        obj.put("phase", state.getPhase().getWireValue());
        obj.put("sessionId", state.getSessionId());
        obj.put("pointCount", state.getPointCount());
        return obj;
    }
}
