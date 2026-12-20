package app.atlasseal.travel

import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Pure JVM-testable active-session state machine bridging LocationForegroundService
 * and ActiveSessionLocationPlugin.
 *
 * Guarantees:
 * - Recording starts ONLY after an explicit [startSession] / [resumeSession] call.
 * - Location points received while [Phase.IDLE] or [Phase.PAUSED] are dropped immediately.
 * - Pausing or stopping transitions state synchronously so no trailing point leaks through.
 */
object LocationSessionBridge {
    enum class Phase(val wireValue: String) {
        IDLE("idle"),
        RECORDING("recording"),
        PAUSED("paused")
    }

    data class SessionState(
        val phase: Phase,
        val sessionId: String?,
        val pointCount: Int
    )

    data class LocationPoint(
        val lat: Double,
        val lng: Double,
        val alt: Double?,
        val accuracy: Double?,
        val speed: Double?,
        val bearing: Double?,
        val ts: Long,
        val provider: String,
        val sessionId: String
    )

    interface Listener {
        fun onLocationPoint(point: LocationPoint)
        fun onSessionStateChanged(state: SessionState)
    }

    private val lock = Any()
    private val listeners = CopyOnWriteArraySet<Listener>()

    @Volatile
    private var currentState = SessionState(phase = Phase.IDLE, sessionId = null, pointCount = 0)

    @JvmStatic
    fun getState(): SessionState = currentState

    @JvmStatic
    fun addListener(listener: Listener) {
        listeners.add(listener)
    }

    @JvmStatic
    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    @JvmStatic
    fun startSession(requestedSessionId: String? = null): SessionState {
        val next = synchronized(lock) {
            val id = requestedSessionId?.trim()?.takeIf { it.isNotEmpty() } ?: UUID.randomUUID().toString()
            SessionState(phase = Phase.RECORDING, sessionId = id, pointCount = 0).also {
                currentState = it
            }
        }
        notifyState(next)
        return next
    }

    @JvmStatic
    fun pauseSession(): SessionState {
        val next = synchronized(lock) {
            val prev = currentState
            val updated = if (prev.phase == Phase.RECORDING && prev.sessionId != null) {
                prev.copy(phase = Phase.PAUSED)
            } else {
                prev
            }
            currentState = updated
            updated
        }
        notifyState(next)
        return next
    }

    @JvmStatic
    fun resumeSession(): SessionState {
        val next = synchronized(lock) {
            val prev = currentState
            val id = prev.sessionId ?: UUID.randomUUID().toString()
            val updated = SessionState(
                phase = Phase.RECORDING,
                sessionId = id,
                pointCount = if (prev.sessionId != null) prev.pointCount else 0
            )
            currentState = updated
            updated
        }
        notifyState(next)
        return next
    }

    @JvmStatic
    fun stopSession(): SessionState {
        val next = synchronized(lock) {
            val prev = currentState
            val updated = SessionState(phase = Phase.IDLE, sessionId = null, pointCount = prev.pointCount)
            currentState = updated
            updated
        }
        notifyState(next)
        return next
    }

    @JvmStatic
    fun resetForTest() {
        synchronized(lock) {
            currentState = SessionState(phase = Phase.IDLE, sessionId = null, pointCount = 0)
            listeners.clear()
        }
    }

    @JvmStatic
    fun dispatchLocation(
        lat: Double,
        lng: Double,
        alt: Double?,
        accuracy: Double?,
        speed: Double?,
        bearing: Double?,
        ts: Long,
        provider: String
    ): LocationPoint? {
        if (!lat.isFinite() || !lng.isFinite()) return null
        val emitted: LocationPoint
        val updatedState: SessionState
        synchronized(lock) {
            val state = currentState
            val sessionId = state.sessionId
            if (state.phase != Phase.RECORDING || sessionId == null) {
                return null
            }
            updatedState = state.copy(pointCount = state.pointCount + 1)
            currentState = updatedState
            emitted = LocationPoint(
                lat = lat,
                lng = lng,
                alt = alt?.takeIf { it.isFinite() },
                accuracy = accuracy?.takeIf { it.isFinite() },
                speed = speed?.takeIf { it.isFinite() },
                bearing = bearing?.takeIf { it.isFinite() },
                ts = ts,
                provider = provider,
                sessionId = sessionId
            )
        }
        for (listener in listeners) {
            listener.onLocationPoint(emitted)
        }
        return emitted
    }

    private fun notifyState(state: SessionState) {
        for (listener in listeners) {
            listener.onSessionStateChanged(state)
        }
    }
}
