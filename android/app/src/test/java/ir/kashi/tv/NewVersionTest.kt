package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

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
