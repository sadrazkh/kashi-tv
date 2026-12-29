package ir.kashi.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NewsTest {
    private var saved: String? = null
    private var sign: String? = null
    private var boot = "a"
    private var now = 1_800_000_000_000L
    private var elapsed = 0L
    private var net: Boolean? = true
    private var vpn: Boolean? = null
    private var free = 4_000_000_000L
    private var rest = false
    private lateinit var news: News

    /** Kashi comes up: in a new start of the box, or in the same one after an update. */
    private fun open() { news = News(saved, { saved = it }, sign, { sign = it }, boot, 1_790_000_000_000L, { now }, { elapsed }); look() }
    private fun look(slept: Boolean = false) = news.look(net, vpn, free, rest, slept)
    private fun pass(ms: Long) { repeat((ms / 5_000).toInt()) { now += 5_000; elapsed += 5_000; look() } }
    /** The box is off for [ms], and Kashi is there eight seconds after it is on again. [clock]: what the box then takes for the time. */
    private fun off(ms: Long, clock: Long = now + ms + 8_000) { now = clock; elapsed = 8_000; boot += "x"; open() }
    private fun all() = news.json().let { a -> List(a.length()) { a.getJSONObject(it) } }
    private fun said() = all().map { it.getString("what") + " " + if (it.isNull("ms")) "…" else "${it.getLong("ms") / 1000}" }

    @Test fun aPowerCut() {
        open(); pass(600_000); assertEquals("the first start with this Kashi is no news", emptyList<String>(), said())
        val at = now; val n = news.n
        off(2 * HOUR); assertEquals(listOf("dark 7200"), said()); assertEquals(at, all()[0].getLong("at")); assertEquals("", all()[0].getString("by")); assertTrue(news.n != n)
        assertFalse("the clock may still jump", news.steady); pass(30_000); assertTrue(news.steady)
        val b = news.back(null)!!; assertEquals(News.DARK, b.what); assertEquals(2 * HOUR, b.ms)
        assertNull("once", news.back(null)); open(); assertNull("over an update too", news.back(null)); assertEquals(listOf("dark 7200"), said())
        // it was on for less than a minute since its last sign
        pass(55_000); off(60_000); assertEquals(2, all().size); assertTrue(said()[0], all()[0].getLong("ms") in 60_000L..120_000L)
    }

    @Test fun aClockThatIsWrongAtTheStart() {
        open(); pass(600_000); val at = now
        off(0, clock = 1_300_000_000_000L); pass(300_000); assertEquals("nobody knows yet how long", emptyList<String>(), said()); assertNull(news.back(null)); assertFalse(news.right)
        open(); now = at + 2 * HOUR + elapsed; look()
        assertEquals(listOf("dark 7200"), said()); assertEquals(at, all()[0].getLong("at")); assertFalse(news.steady); pass(30_000); assertEquals(2 * HOUR, news.back(null)!!.ms)
        // a box may wake with the time it had saved: that looks right until the internet is back
        news.alive(false); val then = now; off(0, clock = now + 8_000); assertEquals("dark 0", said()[0]); val n = news.n
        now = then + HOUR + elapsed; look(); assertEquals(listOf("dark 3600", "dark 7200"), said()); assertTrue(news.n != n)
    }

    @Test fun offAndOnAgainBeforeTheTimeIsKnown() {
        open(); pass(600_000); val at = now
        repeat(3) { off(0, clock = 1_300_000_000_000L); pass(60_000) }
        off(0, clock = at + 3 * HOUR + 8_000); assertEquals(listOf("dark 10800"), said())
    }

    @Test fun aClockThatWasNeverRight() {
        now = 1_300_000_000_000L; net = false
        open(); pass(600_000); off(HOUR); assertEquals(emptyList<String>(), said())
        net = true; now = 1_800_000_000_000L; look(); assertEquals("what had no time has none now", emptyList<String>(), said())
        // and one that was a year ahead, until the power went
        now += 366L * 24 * HOUR; look(); pass(60_000); off(0, clock = 1_800_000_000_000L + HOUR); assertEquals(emptyList<String>(), said())
        pass(900_000); assertEquals("never less than nothing", emptyList<String>(), said()); assertTrue(news.right)
        pass(60_000); off(HOUR); assertEquals(1, all().size); assertTrue(all()[0].getLong("ms") in HOUR..HOUR + 60_000)
    }

    @Test fun switchedOff() {
        open(); pass(600_000); news.leave(News.OFF, "", false); off(HOUR)
        assertEquals(listOf("off 3600"), said()); pass(60_000); assertNull("whoever did it knows", news.back(null))
        // but where the phones were told that it is gone, they are told that it is back
        news.leave(News.OFF, "", false); off(HOUR); news.back(3_000_000L)!!.let { assertEquals(News.OFF, it.what); assertEquals(HOUR, it.ms) }
        // Android said it, and nothing came of it
        news.leave(News.OFF, "", false); pass(240_000); assertEquals("", news.leaving); off(HOUR); assertEquals("dark 3600", said()[0])
    }

    @Test fun restartedByAPhone() {
        open(); pass(600_000); news.leave(News.RESTART, "صدرا", false)
        news.leave(News.OFF, "", false); assertEquals("Android calls it a shutdown too", News.RESTART, news.leaving)
        off(40_000); assertEquals(listOf("restart 40"), said()); assertEquals("صدرا", all()[0].getString("by")); assertEquals("", news.leaving)
        pass(60_000); assertNull(news.back(null))
        news.leave(News.RESTART, "مامان", false); off(25 * MINUTE); news.back(24 * MINUTE)!!.let { assertEquals(News.RESTART, it.what); assertEquals(25 * MINUTE, it.ms) }
    }

    @Test fun anUpdateOfKashiIsNoNews() {
        open(); pass(600_000); now += 90_000; elapsed += 90_000; open(); assertEquals(emptyList<String>(), said())
        // what was going on goes on
        net = false; pass(180_000); assertEquals(listOf("net …"), said()); val id = all()[0].getString("id"); open(); assertEquals(listOf("net …"), said())
        net = true; pass(5_000); assertEquals(listOf("net 180"), said()); assertEquals(id, all()[0].getString("id"))
        news.leave(News.RESTART, "صدرا", false); open(); assertEquals("and who ends the box is not forgotten", News.RESTART, news.leaving)
    }

    @Test fun aBoxThatSlept() {
        open(); pass(600_000)
        // the screen goes off and the box sleeps; at some time in the night the power goes
        rest = true; news.alive(true); rest = false; off(8 * HOUR); assertEquals(listOf("off 28800"), said()); pass(60_000); assertNull(news.back(null))
        // asleep it has no internet, and needs none
        net = false; pass(60_000); now += 8 * HOUR; elapsed += 8 * HOUR; look(slept = true); pass(60_000); assertEquals(1, all().size)
        pass(120_000); assertEquals("net …", said()[0])
        now += 8 * HOUR; elapsed += 8 * HOUR; look(slept = true); assertTrue("only until it slept: ${said()}", all()[0].getLong("ms") in 1L..300_000L)
        rest = true; pass(600_000); assertEquals("nor is it counted while it may sleep", 2, all().size)
    }

    @Test fun noInternet() {
        open(); net = false; pass(120_000); assertEquals("a modem that starts anew", emptyList<String>(), said()); net = true; pass(60_000)
        net = false; pass(125_000); assertEquals(listOf("net …"), said()); assertTrue(all()[0].isNull("ms")); assertNull("not while it lasts", news.back(null))
        pass(600_000); net = null; pass(5_000); assertEquals("nobody looked", listOf("net …"), said())
        net = true; pass(5_000); assertEquals(listOf("net 730"), said()); assertEquals(News.NET, news.back(null)!!.what)
        net = false; pass(300_000); net = true; pass(5_000); assertEquals(2, all().size); assertNull("nobody waited for it", news.back(null))
        // the power goes meanwhile: the one ends where the other begins
        net = false; pass(600_000); news.alive(false); off(HOUR); assertEquals(listOf("dark 3600", "net 595"), said().take(2))
    }

    @Test fun theVpn() {
        open(); vpn = false; pass(600_000); assertEquals(emptyList<String>(), said()); assertEquals(emptyList<String>(), news.begun())
        pass(5_000); assertEquals(listOf("vpn …"), said()); val at = all()[0].getLong("at"); assertEquals(listOf(News.VPN), news.begun()); assertEquals("once", emptyList<String>(), news.begun())
        open(); assertEquals(emptyList<String>(), news.begun())
        off(HOUR); assertEquals("it is still not up", listOf("dark 3600", "vpn …"), said()); assertEquals(emptyList<String>(), news.begun())
        vpn = true; pass(5_000); assertEquals(now - at, all()[1].getLong("ms")); assertEquals(at, all()[1].getLong("at"))
        // with no internet it cannot be, and one that nobody wants need not be
        vpn = false; net = false; pass(900_000); assertEquals(listOf("net …"), said().take(1)); vpn = null; net = true; pass(900_000); assertEquals(3, all().size)
    }

    @Test fun aFullStorage() {
        open(); free = 499_000_000; look(); assertEquals(listOf("full …"), said()); assertEquals(listOf(News.FULL), news.begun())
        for (n in listOf(501L, 480L, 690L, 450L)) { free = n * 1_000_000; pass(5_000) }; assertEquals("it does not come and go", listOf("full …"), said()); assertEquals(emptyList<String>(), news.begun())
        free = 701_000_000; pass(5_000); assertEquals(listOf("full 25"), said())
        // over before anybody could be told
        free = 1; look(); free = 4_000_000_000; pass(5_000); assertEquals(2, all().size); assertEquals(emptyList<String>(), news.begun())
    }

    @Test fun whatIsToldWhenItIsBack() {
        // a modem takes longer to come back than the box: neither alone was long, and to who waits it is one
        open(); pass(600_000); net = false; off(480_000); pass(300_000); net = true; pass(5_000)
        assertEquals(listOf("net 305", "dark 480"), said()); news.back(null)!!.let { assertEquals(News.DARK, it.what); assertEquals(793_000L, it.ms) }
        pass(600_000); off(180_000); pass(60_000); assertNull("short, and nobody was told", news.back(null)); assertNull(news.back(null))
        pass(600_000); off(180_000); assertEquals("short, but the phones were told", News.DARK, news.back(620_000L)!!.what)
        news.back(700_000L)!!.let { assertEquals("only the relay missed it", "", it.what); assertEquals(700_000L, it.ms) }
    }

    @Test fun neverMoreThanFifty() {
        free = 1; open(); repeat(60) { pass(60_000); off(HOUR) }
        assertEquals(News.MAX, all().size); assertEquals("what still goes on stays", "full …", said().last()); assertEquals(49, said().count { it == "dark 3600" })
        assertEquals(all().map { it.getLong("at") }, all().map { it.getLong("at") }.sortedDescending()); assertEquals(News.MAX, all().map { it.getString("id") }.toSet().size)
        assertEquals(News.MAX, JSONObject(saved!!).getJSONArray("news").length())
    }

    @Test fun whatIsKeptIsBroken() {
        saved = "x"; sign = "{"; open(); pass(60_000); off(HOUR); assertEquals(listOf("dark 3600"), said())
        sign = ""; boot = "z"; open(); assertEquals("without a sign nobody knows", listOf("dark 3600"), said())
    }

    @Test fun whetherTheBoxMaySleep() {
        var kept: Boolean? = null; var e = 0L; var awake = 0L; var r = Rest(false) { kept = it }
        fun pass(ms: Long): Boolean { e += ms; awake += ms; return r.look(e, awake) }
        fun sleep(ms: Long): Boolean { e += ms; awake += 1_000; return r.look(e, awake) }
        assertFalse(pass(5_000)); assertFalse(r.now(e))
        // asleep at once, as many are: that is no lesson
        r.screen(false, e); assertTrue(r.now(e)); assertTrue(sleep(HOUR)); assertNull(kept); assertTrue(r.now(e)); r.screen(true, e); assertFalse(r.now(e)); pass(5_000)
        // this one runs on
        r.screen(false, e); pass(290_000); assertTrue(r.now(e)); pass(10_000); assertFalse(r.now(e)); r.screen(false, e); assertFalse("said twice", r.now(e))
        // and sleeps after all: from now on it is known for that
        assertTrue(sleep(HOUR)); assertEquals(true, kept); pass(400_000); assertTrue(r.now(e)); r.screen(true, e); pass(5_000); assertFalse(r.now(e))
        r = Rest(kept!!) { kept = it }; pass(5_000); r.screen(false, e); pass(400_000); assertTrue(r.now(e))
        // until it runs through hours of it
        pass(3 * HOUR); assertEquals(false, kept); assertFalse(r.now(e))
    }

    private companion object { const val MINUTE = 60_000L; const val HOUR = 3_600_000L }
}
