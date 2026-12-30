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

    @Test fun notWithinOneStart() {
        box("1").look(10 * min, news); assertNull("Kashi alone was started anew", box("1").asks(11 * min))
        // something else is on by now
        val b = box("2"); b.look(12 * min, film); assertNull(b.asks(12 * min)); assertEquals(film, box("3").asks(12 * min)!!.first)
        for (broken in listOf("", "{", "{}", """{"boot":"9","kind":"live"}""")) assertNull(Last(broken, {}, "1").asks(0))
    }
}
