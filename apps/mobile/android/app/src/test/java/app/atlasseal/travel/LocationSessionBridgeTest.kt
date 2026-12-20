package app.atlasseal.travel

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class LocationSessionBridgeTest {

    @Before
    fun setUp() {
        LocationSessionBridge.resetForTest()
    }

    @After
    fun tearDown() {
        LocationSessionBridge.resetForTest()
    }

    @Test
    fun enforcesStrictActiveSessionOnlyLifecycle() {
        val points = mutableListOf<LocationSessionBridge.LocationPoint>()
        val states = mutableListOf<LocationSessionBridge.SessionState>()
        LocationSessionBridge.addListener(object : LocationSessionBridge.Listener {
            override fun onLocationPoint(point: LocationSessionBridge.LocationPoint) {
                points.add(point)
            }

            override fun onSessionStateChanged(state: LocationSessionBridge.SessionState) {
                states.add(state)
            }
        })

        // Idle: points are strictly dropped (zero passive background location)
        assertNull(
            LocationSessionBridge.dispatchLocation(35.68, 139.76, 40.0, 5.0, null, null, 1000L, "gps")
        )
        assertEquals(0, points.size)

        // Start session
        val started = LocationSessionBridge.startSession("trip-001")
        assertEquals(LocationSessionBridge.Phase.RECORDING, started.phase)
        assertEquals("trip-001", started.sessionId)

        val p1 = LocationSessionBridge.dispatchLocation(35.68, 139.76, 40.0, 5.0, 1.2, 90.0, 2000L, "gps")
        assertNotNull(p1)
        assertEquals("trip-001", p1?.sessionId)
        assertEquals(1, LocationSessionBridge.getState().pointCount)

        // Pause: points dropped immediately
        val paused = LocationSessionBridge.pauseSession()
        assertEquals(LocationSessionBridge.Phase.PAUSED, paused.phase)
        assertNull(
            LocationSessionBridge.dispatchLocation(35.69, 139.77, null, 6.0, null, null, 3000L, "gps")
        )
        assertEquals(1, points.size)

        // Resume: same session continues
        val resumed = LocationSessionBridge.resumeSession()
        assertEquals(LocationSessionBridge.Phase.RECORDING, resumed.phase)
        assertEquals("trip-001", resumed.sessionId)
        assertNotNull(
            LocationSessionBridge.dispatchLocation(35.70, 139.78, null, 4.0, null, null, 4000L, "gps")
        )
        assertEquals(2, points.size)
        assertEquals(2, LocationSessionBridge.getState().pointCount)

        // Stop: clears session & drops any trailing points
        val stopped = LocationSessionBridge.stopSession()
        assertEquals(LocationSessionBridge.Phase.IDLE, stopped.phase)
        assertNull(stopped.sessionId)
        assertNull(
            LocationSessionBridge.dispatchLocation(35.71, 139.79, null, 4.0, null, null, 5000L, "gps")
        )
        assertEquals(2, points.size)
        assertEquals(4, states.size)
    }
}
