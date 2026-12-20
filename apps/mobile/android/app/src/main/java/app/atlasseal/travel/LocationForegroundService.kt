package app.atlasseal.travel

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.location.LocationListenerCompat

/**
 * Active-session-only foreground location service for AtlasSeal.
 *
 * Security & privacy guarantees:
 * - Never runs at boot and never restarts after process termination (START_NOT_STICKY).
 * - Displays an unmistakable ongoing notification with a direct Stop action while active.
 * - Immediately removes location listeners, clears foreground status, and terminates itself
 *   on pause, stop, or task removal.
 */
class LocationForegroundService : Service(), LocationListenerCompat {

    private var locationManager: LocationManager? = null
    private var updatesRegistered = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        locationManager = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        when (action) {
            ACTION_START, ACTION_RESUME -> {
                promoteToForeground()
                if (!hasLocationPermission()) {
                    LocationSessionBridge.stopSession()
                    teardownAndStop()
                    return START_NOT_STICKY
                }
                startLocationUpdates()
                return START_NOT_STICKY
            }
            ACTION_PAUSE -> {
                LocationSessionBridge.pauseSession()
                teardownAndStop()
                return START_NOT_STICKY
            }
            ACTION_STOP, ACTION_NOTIFICATION_STOP -> {
                LocationSessionBridge.stopSession()
                teardownAndStop()
                return START_NOT_STICKY
            }
            else -> {
                teardownAndStop()
                return START_NOT_STICKY
            }
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        LocationSessionBridge.stopSession()
        teardownAndStop()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        stopLocationUpdates()
        super.onDestroy()
    }

    override fun onLocationChanged(location: Location) {
        LocationSessionBridge.dispatchLocation(
            lat = location.latitude,
            lng = location.longitude,
            alt = if (location.hasAltitude()) location.altitude else null,
            accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
            speed = if (location.hasSpeed()) location.speed.toDouble() else null,
            bearing = if (location.hasBearing()) location.bearing.toDouble() else null,
            ts = if (location.time > 0L) location.time else System.currentTimeMillis(),
            provider = location.provider ?: "unknown"
        )
    }

    private fun promoteToForeground() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(): Notification {
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            REQUEST_OPEN_APP,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, LocationForegroundService::class.java).apply {
            action = ACTION_NOTIFICATION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            REQUEST_STOP_SESSION,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setContentTitle(getString(R.string.location_notification_title))
            .setContentText(getString(R.string.location_notification_body))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(contentPendingIntent)
            .addAction(
                0,
                getString(R.string.location_notification_stop),
                stopPendingIntent
            )
            .build()
    }

    private fun ensureNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.location_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = getString(R.string.location_channel_description)
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ActivityCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarse = ActivityCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun startLocationUpdates() {
        val manager = locationManager ?: return
        if (!hasLocationPermission()) return

        stopLocationUpdates()

        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
        for (provider in providers) {
            try {
                if (manager.isProviderEnabled(provider)) {
                    manager.requestLocationUpdates(
                        provider,
                        MIN_TIME_MS,
                        MIN_DISTANCE_M,
                        this,
                        Looper.getMainLooper()
                    )
                    updatesRegistered = true
                }
            } catch (_: SecurityException) {
                // Permission may have been revoked between check and call.
            } catch (_: IllegalArgumentException) {
                // Provider unavailable on this device configuration.
            }
        }
    }

    private fun stopLocationUpdates() {
        if (!updatesRegistered) return
        try {
            locationManager?.removeUpdates(this)
        } catch (_: SecurityException) {
            // Safe to ignore during teardown.
        } finally {
            updatesRegistered = false
        }
    }

    private fun teardownAndStop() {
        stopLocationUpdates()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    companion object {
        const val ACTION_START = "app.atlasseal.travel.action.START_LOCATION_SESSION"
        const val ACTION_RESUME = "app.atlasseal.travel.action.RESUME_LOCATION_SESSION"
        const val ACTION_PAUSE = "app.atlasseal.travel.action.PAUSE_LOCATION_SESSION"
        const val ACTION_STOP = "app.atlasseal.travel.action.STOP_LOCATION_SESSION"
        const val ACTION_NOTIFICATION_STOP = "app.atlasseal.travel.action.NOTIFICATION_STOP"

        private const val CHANNEL_ID = "atlasseal_active_trip"
        private const val NOTIFICATION_ID = 41021
        private const val REQUEST_OPEN_APP = 1001
        private const val REQUEST_STOP_SESSION = 1002
        private const val MIN_TIME_MS = 3_000L
        private const val MIN_DISTANCE_M = 5.0f

        @JvmStatic
        fun startIntent(context: Context, resume: Boolean): Intent {
            return Intent(context, LocationForegroundService::class.java).apply {
                action = if (resume) ACTION_RESUME else ACTION_START
            }
        }

        @JvmStatic
        fun stopIntent(context: Context, pauseOnly: Boolean): Intent {
            return Intent(context, LocationForegroundService::class.java).apply {
                action = if (pauseOnly) ACTION_PAUSE else ACTION_STOP
            }
        }
    }
}
