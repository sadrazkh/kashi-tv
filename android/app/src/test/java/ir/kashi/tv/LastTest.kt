package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** What was on when the power went. */
class LastTest {
    private var saved: String? = null
    private var writes = 0
    private val news = Last.On("live", "irib", "اخبار"); private val film = Last.On("film", "f1", "جدایی")
    private val min = 60_000L
    private fun box(boot: String) = Last(saved, { saved = it; writes++ }, boot)

    @Test fun itIsAskedAboutOnce() {
        val a = box("1"); assertNull(a.asks(0)); a.look(10 * min, news)
        val b = box("2"); assertEquals(news to 8 * min, b.asks(18 * min)); b.look(18 * min, null); b.look(20 * min, null)
        // the power goes again before anybody was asked
        val c = box("3"); assertEquals(news to 11 * min, c.asks(21 * min)); c.done(); assertNull(c.asks(21 * min)); assertNull(saved); assertNull(box("4").asks(22 * min))
    }

    @Test fun onlyWhatWasOnAtTheEnd() {
        val a = box("1"); a.look(10 * min, news); a.look(11 * min, film); assertEquals("جدایی", box("2").asks(12 * min)!!.first.label)
        // a moment with nothing, between two channels
        a.look(12 * min, null); a.look(12 * min + 30_000, null); assertEquals(film, box("2").asks(13 * min)!!.first)
        a.look(13 * min, null); assertNull("somebody ended it", saved); assertNull(box("2").asks(14 * min))
        a.look(20 * min, null); a.look(21 * min, news); a.look(21 * min + 5_000, null); a.look(21 * min + 10_000, news); a.look(22 * min + 10_000, null); a.look(22 * min + 20_000, null); assertEquals("counted from the last moment it was on", news, box("2").asks(23 * min)!!.first)
    }

    @Test fun whenThePowerWentIsKnown() {
        val a = box("1"); var t = 0L; while (t <= 60 * min) { a.look(t, news); t += 5_000 }
        assertEquals("not each time", 13, writes); assertEquals(0L, box("2").asks(60 * min)!!.second)
        assertEquals(12 * 60 * min, box("2").asks(13 * 60 * min)!!.second); assertNull("that was yesterday's", box("2").asks(13 * 60 * min + 1)); assertNull(saved)
        // the clock was put back meanwhile
        a.look(50 * min, news); assertEquals(0L, box("2").asks(50 * min - 1_000)!!.second); assertNull(box("2").asks(40 * min))
    }

    @Test fun aTvThatWasSwitchedOffStaysQuiet() {
        val a = box("1"); a.look(10 * min, news); a.off(); assertNull(saved); assertNull(box("2").asks(11 * min)); a.look(12 * min, film); assertEquals(film, box("2").asks(13 * min)!!.first)
        // off in the minute after a start, before anybody was asked: the TV that comes back with the box may do so
        val b = box("2"); b.off(); assertEquals(film, b.asks(13 * min)!!.first); assertEquals(film, box("3").asks(13 * min)!!.first)
    }

    @Test fun whatBringsTheBoxDownIsNotStartedForEver() {
        box("1").look(10 * min, film)
        val b = box("2"); b.asks(12 * min); assertEquals(false, b.again); b.done(12 * min); assertNull(saved); b.look(12 * min + 15_000, film)
        val c = box("3"); assertEquals(film, c.asks(14 * min)!!.first); assertEquals("two minutes later the box was off again", true, c.again); c.done(); c.look(15 * min, film); assertEquals("somebody said yes", false, box("4").again)
        // it was on for a good while after it had gone on by itself
        val d = box("4"); d.done(16 * min); d.look(16 * min, film); d.look(21 * min, film); assertEquals(true, box("5").again); d.look(26 * min, film); assertEquals(false, box("5").again)
        // Kashi alone was started anew meanwhile
        val e = box("5"); e.done(30 * min); e.look(30 * min, film); box("5").look(35 * min, film); assertEquals(true, box("6").again)
    }

    @Test fun notWithinOneStart() {
        box("1").look(10 * min, news); val same = box("1"); assertNull("Kashi alone was started anew", same.asks(11 * min))
        assertEquals("and before it has looked", news, box("2").asks(11 * min)!!.first); same.look(11 * min, null); same.look(12 * min, null); assertNull("it was no longer on", saved); box("1").look(10 * min, news)
        // something else is on by now
        val b = box("2"); b.look(12 * min, film); assertNull(b.asks(12 * min)); assertEquals(film, box("3").asks(12 * min)!!.first)
        for (broken in listOf("", "{", "{}", """{"boot":"9","kind":"live"}""")) assertNull(Last(broken, {}, "1").asks(0))
    }
}
