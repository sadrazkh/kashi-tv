package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CallsTest {
    private var saved: String? = null
    private var now = 1_800_000_000_000L
    private val sane = 1_700_000_000_000L
    private fun calls(stored: String? = null) = Calls(stored, { saved = it }, sane) { now }

    @Test fun oneOfThemAnswers() {
        val c = calls(); assertNull(c.open("a")); assertEquals(0L, c.lately(60_000))
        val id = c.ask("").id; for (p in listOf("a", "b")) assertEquals(id, c.open(p)!!.id); assertEquals(now, c.lately(60_000)); now += 61_000; assertEquals(0L, c.lately(60_000))
        assertNull("no such one", c.answer("x", "a", "سارا")); val a = c.answer(id, "a", "سارا")!!; assertTrue(a.first); assertNull(c.open("a")); assertNull(c.open("b"))
        val late = c.answer(id, "b", "صدرا")!!; assertFalse(late.first); assertEquals("سارا", late.call.by)
        val o = c.json("b").getJSONObject(0); assertEquals("سارا", o.getString("by")); assertEquals(now, o.getLong("done")); assertFalse(o.getBoolean("mine")); assertEquals("nobody's id goes to a phone", setOf("id", "at", "mine", "by", "done"), o.keys().asSequence().toSet())
    }

    @Test fun underAMessageItIsForItsSenderAlone() {
        val c = calls(); val id = c.ask("a").id; assertNull(c.open("b")); assertNull(c.answer(id, "b", "صدرا")); assertEquals(0, c.json("b").length()); assertTrue(c.json("a").getJSONObject(0).getBoolean("mine"))
        // everybody is asked beside it, and the last word counts
        val all = c.ask("").id; assertEquals(all, c.open("a")!!.id); assertTrue(c.answer(all, "b", "صدرا")!!.first); assertEquals("hers is still open", id, c.open("a")!!.id)
    }

    @Test fun askedOnceMore() {
        val c = calls(); val first = c.ask("").id; now += 5_000; val second = c.ask("").id; assertNotEquals(first, second); assertEquals(1, c.json("a").length()); assertNull(c.answer(first, "a", "سارا"))
        val again = calls(saved); assertEquals("after a power cut, too", second, again.open("a")!!.id); now += 86_400_000; assertNull("a day later it is no news", again.open("a"))
        repeat(30) { c.answer(c.ask("").id, "a", "سارا") }; assertEquals(20, c.json("a").length()); assertNull(calls("{ broken").open("a"))
    }

    @Test fun askedForWithAWrongClock() {
        now = 1_230_000_000_000L; val c = calls(); val id = c.ask("").id; assertEquals(id, c.open("a")!!.id); now += 5_000; assertEquals(now - 5_000, c.lately(60_000))
        now = 1_800_000_000_000L; assertEquals("the clock was put right: it is still asked for", id, c.open("a")!!.id); assertEquals(now, calls(saved).json("a").getJSONObject(0).getLong("at"))
        now += 86_400_000; assertNull("and a day later it is over", c.open("a"))
    }

    @Test fun whomItReached() {
        assertEquals(listOf("", "سارا", "سارا و صدرا", "سارا، صدرا و مینا", "سارا، صدرا و ۲ نفر دیگر"), listOf(listOf(), listOf("سارا"), listOf("سارا", "صدرا"), listOf("سارا", "صدرا", "مینا"), listOf("سارا", "صدرا", "مینا", "علی")).map(::names))
        assertEquals("A, B and 2 others", Tongue.speaking(Tongue.EN) { names(listOf("A", "B", "C", "D")) })
    }
}
