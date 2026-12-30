package ir.kashi.tv

import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue

/**
 * How large the TV writes, as the family chose it: as it was drawn, larger, or very large. Every screen was drawn to be filled by its
 * first size, so the larger ones are tried and give way: the letters shrink again until nothing is cut, and never below the first.
 */
internal object Letters {
    val SIZES = 0..2
    fun of(chosen: Int): Float = when (chosen) { 1 -> 1.2f; 2 -> 1.4f; else -> 1f }

    /** The small ones grow by the whole of it. What is large already is read well, and has no room beside it. */
    fun size(drawn: Int, by: Float): Float = drawn * (1 + (by - 1) * (1 - ((drawn - 20) / 28f).coerceIn(0f, 1f) * .6f))

    /** The next smaller one, in steps that the eye takes for one. */
    fun less(by: Float): Float = if (by < 1.05f) 1f else by - .05f

    /** A line that ends in the middle of a word: it was wider than its place. [ends]: where each line but the last ends. */
    fun breaks(text: String, ends: List<Int>): Boolean = ends.any { it in 1 until text.length && inWord(text[it - 1]) && inWord(text[it]) }
    private fun inWord(c: Char) = c.isLetter() || Character.getType(c) == Character.NON_SPACING_MARK.toInt()
}

/** The letters of one screen, or of one sentence that has its own place. */
internal class Fit(wish: Float) {
    var by by mutableFloatStateOf(wish)
        private set
    /** Something did not fit. */
    fun tight() { by = Letters.less(by) }
}
/** Null: a screen for whoever sets the box up; it stays as it was drawn. */
internal val LocalFit = compositionLocalOf<Fit?> { null }
