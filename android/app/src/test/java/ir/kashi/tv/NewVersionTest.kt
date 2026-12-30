package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class NewVersionTest {
    private var saved = 0L
    private var now = 1_800_000_000_000L
    private var elapsed = 60_000L
    private fun news(mine: String = "0.7.0") = NewVersion(saved, { saved = it }, { now }, { elapsed }, mine)
    private fun pass(ms: Long) { now += ms; elapsed += ms }

    @Test fun aNewerOneIsAskedAboutAtOnce() {
        val n = news(); assertEquals("", n.ask.value)
        n.found("0.7.0"); assertEquals("", n.latest); assertEquals("", n.ask.value)
        n.found("0.8.0"); assertEquals("0.8.0", n.latest); assertEquals("0.8.0", n.ask.value); assertFalse(n.quiet())
        // its release was taken back
        n.found(""); assertEquals("", n.latest); assertEquals("", n.ask.value)
    }

    @Test fun laterIsGoodForADayAndOverARestart() {
        val n = news(); n.found("0.8.0"); n.later()
        assertEquals("", n.ask.value); assertEquals("0.8.0", n.latest); assertTrue(n.quiet())
        elapsed = 0; pass(20 * HOUR)
        val after = news(); after.found("0.8.0"); assertEquals("", after.ask.value); assertTrue(after.quiet())
        after.found("0.8.1"); assertEquals("", after.ask.value)
        pass(4 * HOUR); after.follow(); assertEquals("0.8.1", after.ask.value); assertFalse(after.quiet())
    }

    @Test fun aBoxThatWokeInThePastIsLeftAlone() {
        news().run { found("0.8.0"); later() }
        val right = now
        now = 1_300_000_000_000L; elapsed = 0
        val n = news(); n.found("0.8.0"); assertEquals("", n.ask.value)
        // its clock is put right an hour after «بعداً»
        now = right + HOUR; n.follow(); assertEquals("", n.ask.value)
        now = right + 25 * HOUR; n.follow(); assertEquals("0.8.0", n.ask.value)
    }

    @Test fun oneWhoseClockIsNeverRightIsAskedAgainAfterADayOn() {
        news().run { found("0.8.0"); later() }
        now = 1_300_000_000_000L; elapsed = 0
        val n = news(); n.found("0.8.0"); pass(23 * HOUR); n.follow(); assertEquals("", n.ask.value)
        pass(2 * HOUR); n.follow(); assertEquals("0.8.0", n.ask.value)
    }

    private companion object { const val HOUR = 3_600_000L }
}

class WhatsNewTest {
    @get:Rule val tmp = TemporaryFolder()
    private val asked = ArrayList<String>()
    private var there: String? = """{"0.10.0":{"fa":["سه","چهار"],"en":["three","four"]},"0.9.1":{"fa":["دو"],"en":["two"]},"0.9.0":{"fa":["یک"],"en":["one"]}}"""
    private fun new(mine: String) = WhatsNew(File(tmp.root, "whatsnew.json"), { asked += it; there }, mine)

    @Test fun whatWasMissedInBetweenToo() {
        val n = new("0.9.0"); assertTrue(n.lines.value.isEmpty())
        n.of("0.10.0"); assertEquals(listOf("سه", "چهار", "دو"), n.lines.value.map { it.fa }); assertEquals(listOf("three", "four", "two"), n.lines.value.map { it.en })
        // it was put on, or its release was taken back
        n.of(""); assertTrue(n.lines.value.isEmpty()); new("0.10.0").run { of("0.10.0"); assertTrue(lines.value.isEmpty()) }
    }

    @Test fun askedForOnce() {
        new("0.9.0").run { of("0.10.0"); of("0.10.0") }; new("0.9.0").of("0.10.0"); assertEquals(listOf("0.10.0"), asked)
        // the next one has a file of its own; while that does not come, what is known of the others is said
        there = null; new("0.9.0").run { of("0.11.0"); assertEquals(3, lines.value.size) }; assertEquals("0.11.0", asked.last())
        there = "<html>no</html>"; new("0.9.0").run { of("0.11.0"); assertEquals(3, lines.value.size) }
    }

    @Test fun nothingIsBetterThanSomethingWrong() {
        for (t in listOf(null, "", "x", "[]", """{"0.10.0":5}""", """{"0.10.0":{"fa":["سه"]}}""", """{"0.10.0":{"fa":[],"en":[]}}""", """{"x":{"fa":["سه"],"en":["three"]}}""")) {
            File(tmp.root, "whatsnew.json").delete(); there = t; new("0.9.0").run { of("0.10.0"); assertTrue("$t", lines.value.isEmpty()) }
        }
        WhatsNew(File(tmp.root, "none.json"), { throw java.io.IOException() }, "0.9.0").run { of("0.10.0"); assertTrue(lines.value.isEmpty()) }
    }

    @Test fun notMoreThanOneReads() {
        val many = (1..20).joinToString(",", "{", "}") { """"0.9.$it":{"fa":["خط $it"],"en":["line $it"]}""" }
        val l = WhatsNew.read(many, "0.9.0", "0.9.19"); assertEquals(WhatsNew.MOST, l.size); assertEquals("line 19", l[0].en); assertEquals("And some more", l.last().en)
    }

    /** The one that goes out with this very version. */
    @Test fun ours() {
        val text = listOf("whatsnew.json", "../whatsnew.json", "../../whatsnew.json").map(::File).first { it.exists() }.readText()
        val newest = org.json.JSONObject(text).keys().asSequence().toList().reduce { a, b -> if (Installer.isNewer(b, a)) b else a }
        assertTrue(WhatsNew.read(text, "0.22.0", newest).size >= 3)
    }
}
