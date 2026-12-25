package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZoneOffset

class BoxClockTest {
    private var saved: String? = null
    private var elapsed = 5_000L
    private var system = PAST
    private fun clock(stored: String? = saved, boot: Int = 7, zone: String = "Asia/Dubai") =
        BoxClock(stored, { saved = it }, boot, { elapsed }, { system }, { zone })

    @Test fun aPhoneSetsItRight() {
        val c = clock()
        assertEquals(PAST, c.ms())
        assertTrue(c.set(NOW, null))
        assertEquals(NOW, c.ms())
        elapsed += 60_000; system += 60_000
        assertEquals(NOW + 60_000, c.ms())
        assertEquals(NOW + 60_000, clock().ms())                // the app starts again, the box did not
    }

    @Test fun theBoxsOwnClockComesFirstOnceItIsRight() {
        val c = clock(); c.set(NOW, null)
        elapsed += 10_000; system = NOW + 10_000 + 29_000       // the time server was reached
        assertEquals(system, c.ms())
        system = PAST                                           // and the phone's word is forgotten
        assertEquals(PAST, c.ms()); assertEquals(PAST, clock().ms())
        system = NOW - 20_000                                   // a phone that is only a little off changes nothing
        c.set(NOW, null); assertEquals(system, c.ms())
    }

    @Test fun aPhonesTimeEndsWithTheNextStartOfTheBox() {
        clock().set(NOW, "Asia/Tehran")
        val after = clock(boot = 8)
        assertEquals(PAST, after.ms())
        assertEquals("Asia/Tehran", after.json().getString("zone"))
        elapsed = 100                                           // a box that does not count its starts
        assertEquals(PAST, clock().ms())
    }

    @Test fun zones() {
        val c = clock()
        assertEquals(ZoneId.of("Asia/Dubai"), c.zone)
        assertTrue(c.set(null, "Europe/Istanbul"))
        assertEquals(ZoneId.of("Europe/Istanbul"), clock().zone)
        c.set(null, "Asia/Tehran")
        assertEquals(ZoneOffset.ofHoursMinutes(3, 30), c.zone)
        assertEquals(ZoneOffset.ofHoursMinutes(3, 30), clock(null, zone = "Iran").zone)
        assertEquals(ZoneOffset.UTC, clock(null, zone = "no such").zone)
    }

    @Test fun whatIsNoTimeOrNoZoneChangesNothing() {
        val c = clock(); c.set(NOW, "Asia/Tehran"); val was = saved
        for ((now, zone) in listOf(0L to null, PAST to null, 5_000_000_000_000L to null, null to "", null to "Tehran", null to "+03:30", NOW + 90_000 to "x; reboot", 1L to "Asia/Dubai"))
            assertFalse("$now $zone", c.set(now, zone))
        assertEquals(was, saved); assertEquals(NOW, c.ms())
        for (bad in listOf("", "x", "{\"zone\":5,\"boot\":7}", "{\"boot\":7,\"now\":3,\"at\":1}")) assertEquals(PAST, clock(bad).ms())
    }

    @Test fun whatThePhonesAreTold() {
        val c = clock(); c.set(NOW, "Asia/Tehran")
        val j = c.json()
        assertEquals(NOW, j.getLong("now")); assertEquals("Asia/Tehran", j.getString("zone")); assertEquals(210, j.getInt("offset"))
        c.set(null, "Europe/Berlin")
        assertEquals(120, c.json().getInt("offset"))            // in summer
    }

    private companion object {
        const val NOW = 1_782_900_000_000L                      // July 2026
        const val PAST = 1_600_000_000_000L
    }
}
