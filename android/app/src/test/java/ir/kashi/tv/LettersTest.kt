package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LettersTest {
    @Test fun smallOnesGrowTheMost() {
        for (n in listOf(14, 20, 28, 52)) assertEquals(n.toFloat(), Letters.size(n, Letters.of(0)), 0f)
        assertEquals(25.2f, Letters.size(18, 1.4f), .01f); assertEquals(28f, Letters.size(20, 1.4f), .01f); assertEquals(52 * 1.16f, Letters.size(52, 1.4f), .01f)
        // what was larger stays larger
        for (by in listOf(1.2f, 1.4f)) for (n in 14..60) assertTrue(Letters.size(n + 1, by) > Letters.size(n, by))
    }

    @Test fun whatDoesNotFitGoesBackToHowItWasDrawnAndNoFurther() {
        val r = Fit(Letters.of(2)); var steps = 0; while (r.by > 1f) { val was = r.by; r.tight(); assertTrue(r.by < was); steps++ }
        assertEquals(1f, r.by, 0f); assertTrue("$steps", steps in 7..9); r.tight(); assertEquals(1f, r.by, 0f)
    }

    @Test fun aWordIsNotBroken() {
        assertTrue(Letters.breaks("فیلترشکن", listOf(5))); assertTrue(Letters.breaks("کانال آشپزی", listOf(6, 9)))
        assertFalse(Letters.breaks("کنترل با گوشی", listOf(6, 9))); assertFalse(Letters.breaks("همه‌ی برنامه‌ها", listOf(6))); assertFalse(Letters.breaks("برنامه‌ها", listOf(7))); assertFalse(Letters.breaks("کاشی", listOf(4))); assertFalse(Letters.breaks("", emptyList()))
        assertFalse(Letters.breaks("MX Player-Pro", listOf(3, 10)))
    }
}
