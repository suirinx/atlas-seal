# AtlasSeal Release R8 / ProGuard Keep Rules
# Preserves Capacitor bridge, reflection-invoked native plugins, WebView JS interfaces,
# foreground location service, and LAN transfer helpers under R8 full-mode shrinking.

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor core bridge, annotations, and plugins
-keep class com.getcapacitor.** { *; }
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.PluginMethod { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Official Capacitor plugins loaded dynamically via capacitor.plugins.json
-keep class com.capacitorjs.plugins.** { *; }

# WebView JavaScript interfaces
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# AtlasSeal native Android activity, plugins, foreground service, and LAN helpers
-keep class app.atlasseal.travel.MainActivity { *; }
-keep class app.atlasseal.travel.ActiveSessionLocationPlugin { *; }
-keep class app.atlasseal.travel.LocationForegroundService { *; }
-keep class app.atlasseal.travel.LocationSessionBridge { *; }
-keep class app.atlasseal.travel.LocationSessionBridge$* { *; }
-keep class app.atlasseal.travel.LanTransferPlugin { *; }
-keep class app.atlasseal.travel.LanHostGuard { *; }
-keep class app.atlasseal.travel.LanHostGuard$* { *; }
-keep class app.atlasseal.travel.LanHttpClient { *; }
-keep class app.atlasseal.travel.LanHttpClient$* { *; }
-keep class app.atlasseal.travel.AppUpdaterPlugin { *; }
-keep class app.atlasseal.travel.UpdateHostGuard { *; }
-keep class app.atlasseal.travel.UpdateHostGuard$* { *; }
-keep class app.atlasseal.travel.UpdateHttpClient { *; }
-keep class app.atlasseal.travel.UpdateHttpClient$* { *; }
-keep class app.atlasseal.travel.SystemAppearancePlugin { *; }

# Cordova compatibility bridge bundled by Capacitor
-keep class org.apache.cordova.** { *; }
-dontwarn org.apache.cordova.**
