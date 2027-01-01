package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class LockTest {
    private val zone = ZoneId.of("Europe/Madrid")
    private val sane = at("2026-01-01T00:00")
    private var saved: String? = null
    private var writes = 0
    private var now = at("2027-01-04T17:00")
    private var elapsed = 1_000_000L
    private fun at(s: String) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()
    private fun lock(boot: String = "a") = Lock(saved, { saved = it; writes++ }, boot, sane, { now }, { zone }, { elapsed })
    private fun Lock.put(vararg kv: Pair<String, Any?>, by: String = "me", phones: Set<String> = setOf("me", "kid", "other")) =
        set(JSONObject().apply { for ((k, v) in kv) put(k, v ?: JSONObject.NULL) }, phones, by)
    /** One that is on, with YouTube shut. */
    private fun on(vararg more: Pair<String, Any?>) = lock().also { assertNull(it.put("on" to true, "pin" to "1234", "apps" to JSONArray(listOf(TUBE)), *more)) }
    private fun pass(minutes: Long) { now += minutes * 60_000; elapsed += minutes * 60_000 }
    /** Nobody knows how long it was off: its own clock begins anew. */
    private fun powerCut(minutes: Long, clock: Boolean = true) { if (clock) now += minutes * 60_000; elapsed = 20_000 }

    @Test fun offItShutsNothing() {
        val l = lock(); assertNull(l.why(TUBE)); assertNull(l.why(Lock.SETTINGS)); assertNull(l.endsIn(TUBE))
        on().let { assertEquals(Lock.Why.APP, it.why(TUBE)); assertEquals(Lock.Why.APP, it.why(Lock.SETTINGS)); assertNull(it.why(VLC)); assertNull(it.why(Lock.FILMS)); assertNull(it.put("on" to false)); assertNull(it.why(TUBE)) }
    }

    @Test fun itIsNotTurnedOnWithoutAPin() {
        val l = lock(); assertNotNull(l.put("on" to true)); assertFalse(l.on)
        for (pin in listOf("", "123", "12345", "12a4", " 123")) assertNotNull(pin, l.put("on" to true, "pin" to pin))
        assertFalse(l.on); assertNull(l.put("on" to true, "pin" to "۱۲۳۴")); assertTrue(l.on); assertTrue(l.opens("1234")); assertTrue(l.opens("١٢٣٤"))
        assertFalse(saved!!.contains("1234")); assertTrue("and it outlives a power cut", lock("b").run { on && opens("1234") && !opens("4321") })
        // what was written by hand without one is off, or nobody could turn it off at the TV
        saved = JSONObject().put("on", true).put("apps", JSONArray(listOf(TUBE))).toString(); assertFalse(lock().on)
    }

    @Test fun nothingOfAWrongRequestIsTaken() {
        val l = on()
        for (bad in listOf("apps" to "x", "apps" to JSONArray(listOf("a b; rm")), "limit" to -1, "limit" to 2000, "limit" to "5", "hours" to JSONArray(listOf(60)), "hours" to JSONArray(listOf(60, 60)), "hours" to JSONArray(listOf(60, 1440)), "on" to "yes", "kids" to 3))
            assertNotNull("$bad", l.put("limit" to 90, bad))
        assertEquals(0, l.limit); assertEquals(setOf(TUBE), l.apps); assertNull(l.hours)
    }

    @Test fun aLeaveOpensOneThingForAWhile() {
        val l = on("apps" to JSONArray(listOf(TUBE, VLC))); l.leave(TUBE, 30)
        assertNull(l.why(TUBE)); assertEquals(Lock.Why.APP, l.why(VLC)); assertEquals(Lock.Why.APP, l.why(Lock.SETTINGS)); assertEquals(30 * 60_000L, l.endsIn(TUBE))
        pass(29); assertNull(l.why(TUBE)); pass(2); assertEquals(Lock.Why.APP, l.why(TUBE))
        l.leave(TUBE, 60); l.leave(TUBE, 10); pass(11); assertEquals("the last word counts", Lock.Why.APP, l.why(TUBE))
        l.leave(TUBE, 60); assertEquals(listOf(TUBE), l.open().map { it.of }); assertTrue(l.end(TUBE)); assertFalse(l.end(TUBE)); assertEquals(Lock.Why.APP, l.why(TUBE))
        // one for all is for the time alone: what is shut always stays so
        l.leave(Lock.ALL, 30); assertEquals(Lock.Why.APP, l.why(TUBE)); assertEquals(Lock.Why.APP, l.why(Lock.SETTINGS))
        // it is not there again when the lock comes back
        l.leave(TUBE, 60); l.put("on" to false); l.put("on" to true); assertEquals(Lock.Why.APP, l.why(TUBE))
    }

    @Test fun pullingThePlugNeitherEndsNorStretchesALeave() {
        on().leave(TUBE, 60); powerCut(10)
        val l = lock("b"); assertNull(l.why(TUBE)); assertEquals(50 * 60_000L, l.endsIn(TUBE)); pass(51); assertEquals(Lock.Why.APP, l.why(TUBE))
        // a box that wakes with a clock nobody can believe, or in the past, gives nothing away
        l.leave(TUBE, 60); powerCut(0); now = at("2020-01-01T00:00"); assertEquals(Lock.Why.APP, lock("c").why(TUBE))
        now = at("2027-01-04T12:00"); assertEquals(Lock.Why.APP, lock("c").why(TUBE))
        // and turning the clock back while it runs helps nobody
        now = at("2027-01-05T12:00"); val m = lock("c").also { it.leave(TUBE, 30) }; now = at("2027-01-05T08:00"); elapsed += 31 * 60_000; assertEquals(Lock.Why.APP, m.why(TUBE))
    }

    @Test fun untilTonight() {
        val l = on(); l.leave(TUBE, Lock.NIGHT); assertEquals(12 * 3_600_000L, l.endsIn(TUBE))                                       // 17:00 to 5:00
        now = at("2027-01-05T00:30"); l.leave(TUBE, Lock.NIGHT); assertEquals("that night is not over yet", 4 * 3_600_000L + 30 * 60_000, l.endsIn(TUBE))
        now = at("2020-01-01T00:00"); l.leave(TUBE, Lock.NIGHT); assertEquals(4 * 3_600_000L, l.endsIn(TUBE))
    }

    @Test fun theHoursOfTheTv() {
        val l = on("hours" to JSONArray(listOf(9 * 60, 21 * 60))); fun why(s: String) = run { now = at(s); l.why(VLC) }
        assertNull(why("2027-01-04T09:00")); assertNull(why("2027-01-04T20:59")); assertEquals(Lock.Why.HOURS, why("2027-01-04T21:00")); assertEquals(Lock.Why.HOURS, why("2027-01-05T08:59"))
        assertEquals(Lock.Why.HOURS, l.why(Lock.FILMS)); assertEquals("its own lock is said first", Lock.Why.APP, l.why(TUBE))
        now = at("2027-01-04T20:58") + 30_000; assertEquals(90_000L, l.endsIn(VLC)); assertEquals(0L, l.endsIn(TUBE))
        now = at("2027-01-04T22:00"); l.leave(Lock.ALL, 30); assertNull(l.why(VLC)); assertEquals(Lock.Why.APP, l.why(TUBE)); assertEquals(30 * 60_000L, l.endsIn(VLC)); pass(31); assertEquals(Lock.Why.HOURS, l.why(VLC))
        // past midnight
        l.put("hours" to JSONArray(listOf(10 * 60, 60))); assertNull(why("2027-01-04T23:59")); assertNull(why("2027-01-05T00:59")); assertEquals(Lock.Why.HOURS, why("2027-01-05T01:00")); assertEquals(Lock.Why.HOURS, why("2027-01-05T09:59"))
        now = at("2027-01-04T23:00"); assertEquals(2 * 3_600_000L, l.endsIn(VLC))
        // a clock that is not right shuts nobody out
        assertNull(why("2020-01-01T03:00")); l.put("hours" to null); assertNull(why("2027-01-05T03:00"))
    }

    @Test fun soMuchADay() {
        val l = on("limit" to 60); assertEquals(60 * 60_000L, l.endsIn(VLC))
        repeat(59) { pass(1); l.spend(60_000) }; assertNull(l.why(VLC)); assertEquals(60_000L, l.endsIn(VLC)); pass(1); l.spend(60_000); assertEquals(Lock.Why.LIMIT, l.why(VLC))
        // it stays used up after a power cut, and with an hour more there is one
        powerCut(5); val m = lock("b"); assertEquals(Lock.Why.LIMIT, m.why(VLC)); m.leave(Lock.ALL, 60); assertNull(m.why(VLC)); pass(61); assertEquals(Lock.Why.LIMIT, m.why(VLC))
        m.put("limit" to 90); assertNull(m.why(VLC)); m.put("limit" to 60)
        // midnight brings nothing new, the morning does
        now = at("2027-01-05T00:10"); assertEquals(Lock.Why.LIMIT, m.why(VLC)); now = at("2027-01-05T05:00"); assertNull(m.why(VLC)); assertEquals(0L, m.used())
    }

    @Test fun aClockThatIsWrongForAWhileGivesNoNewShare() {
        val l = on("limit" to 60); l.spend(3_600_000); assertEquals(Lock.Why.LIMIT, l.why(VLC))
        now = at("2020-01-01T10:00"); powerCut(0); val m = lock("b"); assertEquals(Lock.Why.LIMIT, m.why(VLC))                   // before anything it could believe
        now = at("2027-01-03T10:00"); assertEquals("yesterday, just after a start", Lock.Why.LIMIT, m.why(VLC)); now = at("2027-01-04T18:00"); assertEquals(Lock.Why.LIMIT, m.why(VLC))
        // one that was a day ahead and is put right is right after a while, and the share is not gone for two days
        now = at("2027-01-09T10:00"); assertNull(m.why(VLC)); m.spend(3_600_000); now = at("2027-01-04T18:00"); elapsed = 2_000_000; assertNull(m.why(VLC))
    }

    @Test fun theFlashIsNotWrittenEachTime() {
        val l = on("limit" to 600); val before = writes; repeat(300) { elapsed += 2_000; now += 2_000; l.spend(2_000) }; assertEquals(10, writes - before); assertEquals(600_000L, l.used())
    }

    @Test fun guessing() {
        val l = on(); repeat(Lock.MISSES - 1) { assertFalse(l.opens("0000")); assertEquals(0L, l.waits()) }
        assertTrue("one that was right wipes them out", l.opens("1234")); repeat(Lock.MISSES) { assertFalse(l.opens("000$it")) }
        assertEquals(Lock.REST_MS, l.waits()); assertFalse("the right one waits as well", l.opens("1234")); elapsed += Lock.REST_MS; assertEquals(0L, l.waits())
        assertFalse(l.opens("0000")); assertEquals("and each one after that", Lock.REST_MS, l.waits())
        powerCut(1); val m = lock("b"); assertTrue("nor does pulling the plug help", m.waits() > 0); assertFalse(m.opens("1234")); elapsed += Lock.REST_MS; assertTrue(m.opens("1234")); assertEquals(0L, m.waits())
        repeat(9) { m.opens("0000") }; assertNull(m.put("pin" to "5678")); assertEquals("a grown-up's phone makes a new one", 0L, m.waits()); assertTrue(m.opens("5678")); assertFalse(m.opens("1234"))
    }

    @Test fun manyAtOnceGuessNoMore() {
        val l = on(); val right = java.util.concurrent.atomic.AtomicInteger()
        (1..40).map { i -> kotlin.concurrent.thread { if (l.opens(if (i > 20) "1234" else "%04d".format(i))) right.incrementAndGet() } }.forEach { it.join() }
        // whoever comes first: no more than five wrong ones were looked at between two right ones
        assertTrue(l.waits() > 0 || right.get() == 20)
    }

    @Test fun thePhonesOfTheChildren() {
        val l = lock(); l.came("kid"); assertFalse("with the lock off everybody is a grown-up", l.isKid("kid"))
        on().let { m ->
            m.came("new"); assertTrue(m.isKid("new")); m.grownUp("new"); assertFalse(m.isKid("new"))
            assertNull(m.put("kids" to JSONArray(listOf("kid", "me", "gone")))); assertEquals("not the one in the hand, and nobody who is not there", setOf("kid"), m.kids)
            m.put("on" to false); assertTrue("it stays one while the lock is off", m.isKid("kid")); m.only(setOf("me")); assertFalse(m.isKid("kid"))
        }
    }

    @Test fun whatIsPutOnMeanwhileIsShut() {
        val l = lock(); l.shutToo(VLC); assertTrue(l.apps.isEmpty())
        on().let { m -> val n = m.n; m.shutToo(VLC); assertEquals(Lock.Why.APP, m.why(VLC)); assertTrue(m.n > n); m.shutToo(VLC); assertEquals(n + 1, m.n) }
    }

    @Test fun whoAsksOnThisThread() {
        assertNull(Asker.now)
        Asker.of(Asker.PHONE) { assertEquals(Asker.PHONE, Asker.now); Asker.of(Asker.FAMILY) { assertEquals(Asker.FAMILY, Asker.now) }; assertEquals(Asker.PHONE, Asker.now) }
        runCatching { Asker.of(Asker.PHONE) { throw Locked(TUBE, "YouTube", Lock.Why.APP) } }.let { assertTrue(it.exceptionOrNull() is Locked) }; assertNull(Asker.now)
    }

    private companion object { const val TUBE = "com.google.android.youtube.tv"; const val VLC = "org.videolan.vlc" }
}
