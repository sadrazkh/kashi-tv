package ir.kashi.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.Instant
import java.time.ZoneId

class UsageTest {
    @get:Rule val tmp = TemporaryFolder()
    private val dir get() = File(tmp.root, "usage")
    private var boot = "a"
    private val built = 1_790_000_000_000L
    /** Noon in Tehran. */
    private var now = Instant.parse("2027-01-10T08:30:00Z").toEpochMilli()
    private var elapsed = 1_000_000L
    /** What the box's lines have carried since its start. */
    private val lines = linkedMapOf("eth0" to 500 * MB)
    private var tun: Long? = null
    private var door = false
    private var on = "tv.a"
    private var asked = 0
    private lateinit var u: Usage

    private fun open() { u = Usage(dir, boot, built, { now }, { ZoneId.of("Asia/Tehran") }, { elapsed }) }
    private fun look(s: Int = 10) { now += s * 1000L; elapsed += s * 1000L; u.look(lines, tun, door) { asked++; on } }
    private fun uses(mb: Int, line: String = "eth0") { lines.merge(line, mb * MB, Long::plus); look() }
    /** The box is off for [ms], and its counters begin anew. */
    private fun off(ms: Long = 60_000) { now += ms; elapsed = 90_000; boot += "x"; lines.replaceAll { _, _ -> 0 }; tun = null; open() }

    private fun all() = u.json { "($it)" }
    /** In whole megabytes: "who direct+vpn". */
    private fun sums(n: Int = 1) = all().getJSONObject("sums").getJSONArray("$n").let { a -> List(a.length()) { a.getJSONObject(it) } }.map { "${it.getString("id")} ${it.getLong("direct") / MB}+${it.getLong("vpn") / MB}" }
    private fun days() = all().getJSONArray("days").let { a -> List(a.length()) { a.getJSONArray(it) } }.map { "${it.getString(0)} ${it.getLong(1) / MB}+${it.getLong(2) / MB}" }

    @Test fun whatWasOnHasUsedIt() {
        open(); look(); assertEquals("nobody knows since when the box is on", emptyList<String>(), sums()); assertEquals(0L, u.sofar)
        uses(30); uses(20); on = Usage.LIVE; uses(10); on = Usage.FILMS; uses(5); on = Usage.REST; uses(1)
        assertEquals(listOf("tv.a 50+0", "live 10+0", "films 5+0", "rest 1+0"), sums()); assertEquals(66 * MB, u.sofar)
        val a = all().getJSONObject("sums").getJSONArray("1"); assertEquals("(tv.a)", a.getJSONObject(0).getString("name")); assertEquals("", a.getJSONObject(1).getString("name"))
        assertEquals(listOf("2027-01-10 66+0"), days()); assertEquals("2027-01-10", all().getString("today"))
        // for next to nothing nobody looks what is on, and what came while nobody watched is no app's
        asked = 0; lines.merge("eth0", 60_000, Long::plus); look(); assertEquals(0, asked)
        on = "tv.b"; lines.merge("eth0", 40 * MB, Long::plus); look(300); assertEquals(0, asked); assertEquals("rest 41+0", sums().last())
        // a second line, and one that was taken out and put in again
        lines["wlan0"] = 7 * MB; look(); lines["eth0"] = 3 * MB; look(); assertTrue(sums().toString(), "tv.b 10+0" in sums())
    }

    @Test fun byTheVpnOrPastIt() {
        open(); look(); tun = 0; look()
        fun both(real: Int, inside: Int) { tun = tun!! + inside * MB; uses(real) }
        both(105, 100); assertEquals("its wrapping is the VPN's", listOf("tv.a 0+105"), sums())
        on = "tv.past"; both(50, 0); assertEquals("told to go past it", "tv.past 50+0", sums()[1])
        on = "tv.a"; both(130, 100); assertEquals("something else beside it", listOf("tv.a 0+215", "tv.past 50+0", "rest 20+0"), sums())
        // the live TV has a door of its own, unless it was told to go past the VPN too
        on = Usage.LIVE; door = true; both(40, 10); assertEquals(listOf("live 0+29", "rest 20+11"), sums().drop(2).map { it })
        door = false; both(30, 0); assertEquals("live 30+29", sums()[1])
        // a film from an address goes past it
        on = Usage.FILMS; both(80, 0); assertEquals("films 80+0", sums()[1])
        // the VPN put itself right: its counter begins anew, or does not
        on = "tv.c"; tun = null; look(); tun = 10 * MB; uses(11); tun = 20 * MB; uses(11); assertTrue(sums().toString(), "tv.c 0+22" in sums())
    }

    /** A look in the middle of a download: some of it is on the box's line already, and not out of the VPN yet. */
    @Test fun whatTheVpnWasHolding() {
        fun both(real: Int, inside: Int) { tun = tun!! + inside * MB; uses(real) }
        open(); look(); tun = 0; look(); both(26, 22); assertEquals("nobody can know yet", listOf("tv.a 0+24", "rest 1+0"), sums()); both(0, 3); assertEquals("and now it is known", listOf("tv.a 0+26"), sums()); assertEquals(26 * MB, u.sofar)
        // it had hardly begun, and the first of it looked like an app that goes past the VPN
        on = "tv.b"; both(6, 1); assertTrue(sums().toString(), "tv.b 4+1" in sums()); both(20, 24); assertEquals(setOf("tv.a 0+26", "tv.b 0+26"), sums().toSet())
        // what did go past it stays so, whatever comes by the VPN afterwards
        on = "tv.c"; both(50, 0); repeat(5) { both(21, 20) }; assertEquals("tv.c 50+105", sums()[0])
        // with the VPN off nothing is held any more, and yesterday is over
        on = "tv.d"; both(9, 1); tun = null; look(); tun = 0; look(); both(1, 7); assertEquals("tv.d 7+2", sums().first { "tv.d" in it })
        on = "tv.e"; both(9, 1); now += 24 * HOUR; both(0, 7); assertEquals(emptyList<String>(), sums()); assertTrue("tv.e 7+1" in sums(7))
        assertEquals("nothing came twice, or was lost", (26 + 26 + 155 + 10 + 9) * MB, all().getJSONObject("sums").getJSONArray("7").let { a -> List(a.length()) { a.getJSONObject(it) } }.sumOf { it.getLong("direct") + it.getLong("vpn") })
    }

    @Test fun whatIsToldALittleTooEarly() {
        fun soon(real: Int, tell: () -> Unit) { now += 9_000; elapsed += 9_000; tell(); lines.merge("eth0", real * MB, Long::plus); look(1) }
        open(); look(); soon(3) { u.home(25 * MB) }; assertEquals(emptyList<String>(), sums()); uses(22); assertEquals("it was on its way to a phone at home", emptyList<String>(), sums())
        uses(5); assertEquals("and hides nothing after that", listOf("tv.a 5+0"), sums())
        soon(1) { u.took(Usage.FILMS, 10 * MB, false) }; uses(9); assertEquals(listOf("films 10+0", "tv.a 5+0"), sums())
        soon(0) { u.home(25 * MB) }; look(); uses(7); assertEquals("nor two looks later", setOf("films 10+0", "tv.a 12+0"), sums().toSet())
    }

    @Test fun whatIsKnownByItself() {
        open(); look()
        u.home(100 * MB); uses(104); assertEquals("a phone at home is no internet", emptyList<String>(), sums())
        u.took(Usage.FILMS, 50 * MB, false); u.took(Usage.FILMS, 25 * MB, true); u.home(10 * MB); uses(100)
        assertEquals(listOf("films 52+26", "tv.a 11+0"), sums())
        u.home(100 * MB); uses(1); uses(1); assertEquals("what did not pass here takes nothing of what did", "tv.a 12+0", sums()[1])
    }

    @Test fun overAPowerCut() {
        open(); look(); look(); uses(10); assertTrue(File(dir, "today").isFile)
        val written = File(dir, "today").readText(); repeat(20) { uses(1) }; assertEquals("the flash is spared", written, File(dir, "today").readText())
        repeat(10) { look() }; assertTrue(File(dir, "today").readText() != written)
        // Kashi put on anew in the same start of the box: nothing is lost, and only whose it was is not known
        uses(5); open(); lines.merge("eth0", 2 * MB, Long::plus); look(); assertEquals(listOf("tv.a 30+0", "rest 7+0"), sums())
        // the power goes: at most the last minutes are lost, and what the box did before Kashi was there is counted
        u.keep(); uses(4); off(); assertEquals("told at once, before any look", listOf("tv.a 30+0", "rest 7+0"), sums()); assertEquals(37 * MB, u.sofar); assertTrue(u.any)
        lines["eth0"] = 6 * MB; look(); assertEquals(listOf("tv.a 30+0", "rest 13+0"), sums())
        on = "tv.b"; uses(9); assertEquals("tv.b 9+0", sums()[1])
        assertEquals("nothing is told of what was on", setOf("tv.a", "tv.b", "rest"), File(dir, "today").apply { u.keep() }.readLines()[1].split(' ').drop(1).map { it.substringBefore('=') }.toSet())
    }

    @Test fun aBoxThatDoesNotTell() {
        lines.clear(); open(); repeat(40) { look() }; u.keep(); open(); assertTrue(!u.any); assertEquals(emptyList<String>(), days())
    }

    @Test fun aFilmFromAPhoneStaysNone() {
        open(); assertTrue(!u.any); look(); look(); uses(1)
        // Kashi ends in the middle of it: what it had not written by then would be taken for internet
        u.home(300 * MB); uses(312); look(50); open(); look(); assertEquals(listOf("tv.a 1+0"), sums())
        u.home(50 * MB); uses(52); u.keep(); open(); look(); assertEquals(listOf("tv.a 1+0"), sums())
    }

    @Test fun eachDayOnItsOwn() {
        open(); look(); uses(10); now += 12 * HOUR; uses(20); assertEquals(listOf("2027-01-10 10+0", "2027-01-11 20+0"), days())
        assertEquals(listOf("tv.a 20+0"), sums()); assertEquals(listOf("tv.a 30+0"), sums(7)); assertEquals(20 * MB, u.sofar)
        u.keep(); off(24 * HOUR); look(); uses(1); u.keep(); open(); assertEquals(listOf("2027-01-10 10+0", "2027-01-11 20+0", "2027-01-12 1+0"), days())
        now += 6 * 24 * HOUR; look(); assertEquals(listOf("tv.a 1+0"), sums(7)); assertEquals(listOf("tv.a 31+0"), sums(30))
        // a little over a year of it stays, small
        repeat(420) { now += 24 * HOUR; for (n in 1..3) { on = "tv.app$n"; uses(n) }; u.keep() }
        assertEquals(400, File(dir, "days").readLines().size + 1); assertEquals(365, all().getJSONArray("days").length()); assertTrue(File(dir, "days").length() < 60_000)
        // so many apps in one day have no name each
        repeat(30) { on = "tv.n$it"; uses(1 + it) }; now += 24 * HOUR; uses(1); u.keep(); assertEquals(21, File(dir, "days").readLines().last().split(' ').size - 1)
    }

    @Test fun aClockThatIsWrong() {
        open(); look(); look(); uses(3); u.keep(); off(HOUR); val right = now; now = 1_420_070_400_000L          // as many a box wakes
        look(); uses(5); assertEquals("", all().getString("today")); assertEquals(0, all().getJSONArray("days").length()); assertEquals(0L, u.sofar)
        val before = File(dir, "today").readText(); u.keep(); assertEquals("not written under a day that is none", before, File(dir, "today").readText())
        now = right; uses(1); assertEquals(listOf("tv.a 9+0"), sums()); u.keep(); open(); assertEquals(listOf("tv.a 9+0"), sums())
    }

    @Test fun brokenFiles() {
        dir.mkdirs(); File(dir, "days").writeText("2027-01-08 tv.a=1048576,0\n2027-01-09 tv.a=10\u0000\u0000\n\nx\n"); File(dir, "today").writeText("{\"boot\":")
        open(); look(); uses(2); assertEquals(listOf("tv.a 3+0"), sums(7)); u.keep(); open(); assertEquals(listOf("2027-01-08 1+0", "2027-01-10 2+0"), days())
        on = "نام =,\n"; uses(4); u.keep(); open(); assertEquals("a name that would break it", "rest 4+0", sums().last())
    }

    private companion object { const val MB = 1L shl 20; const val HOUR = 3_600_000L }
}
