package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HungTest {
    private val tube = "com.google.android.youtube.tv"
    private val shell = "  mFocusedApp=ActivityRecord{68564c5 u0 $tube/com.google.android.apps.youtube.tv.activity.ShellActivity} t96}"
    private val main = "  mFocusedApp=ActivityRecord{d624912 u0 $tube/com.google.android.apps.youtube.tv.activity.MainActivity} t98}"
    private val window = "  mCurrentFocus=Window{fec14b3 u0 $tube/com.google.android.apps.youtube.tv.activity.MainActivity}"
    private fun said(vararg lines: String) = lines.joinToString("\n")

    @Test fun oneThatRanBeforeAndShowsNothingHangs() {
        assertTrue(Hung.says(said("  mCurrentFocus=null", shell, "           ", "   01:07:23"), tube, 3_000))
        assertTrue(Hung.says(said("  mCurrentFocus=null", shell, "", "2-00:00:03", ""), tube, 5_500))
    }

    @Test fun oneThatShowsItselfDoesNot() = assertFalse(Hung.says(said(window, main, "           ", "      03:27"), tube, 3_000))

    /** As the real box said it: first how it was when YouTube had last not answered, then how it is. */
    @Test fun whatWasAnHourAgoDoesNotCount() {
        assertFalse(Hung.says(said("  mCurrentFocus=null", shell, window, main, "      03:27"), tube, 3_000))
        assertTrue(Hung.says(said(window, main, "  mCurrentFocus=null", shell, "      03:27"), tube, 3_000))
    }

    @Test fun oneThatHasJustStartedHasItsTime() {
        assertFalse(Hung.says(said("  mCurrentFocus=null", shell, "      00:03"), tube, 3_000))
        assertFalse(Hung.says(said("  mCurrentFocus=null", shell, "      00:06"), tube, 5_500))
    }

    @Test fun anotherAppInFrontIsNotIt() {
        assertFalse(Hung.says(said("  mCurrentFocus=null", "  mFocusedApp=ActivityRecord{7085f4a u0 ir.kashi.tv/.HomeActivity} t88}", "   01:07:23"), tube, 3_000))
        assertFalse(Hung.says(said("  mCurrentFocus=null", "  mFocusedApp=ActivityRecord{7085f4a u0 $tube.kids/.Main} t88}", "   01:07:23"), tube, 3_000))
        assertFalse(Hung.says(said("  mCurrentFocus=null", "  mFocusedApp=null", "   01:07:23"), tube, 3_000))
    }

    /** Android 9 names the app within the token of its window. */
    @Test fun androidNineSaysItInItsOwnWay() =
        assertTrue(Hung.says(said("  mCurrentFocus=null", "  mFocusedApp=AppWindowToken{5f3 token=Token{a1 ActivityRecord{b2 u0 $tube/.Shell t9}}}", "      12:00"), tube, 3_000))

    @Test fun theAppInFrontIsKnownWithoutAWindow() {
        assertEquals(tube, Hung.front(said("  mFocusedApp=ActivityRecord{7085f4a u0 ir.kashi.tv/.HomeActivity} t88}", shell, "")))
        assertEquals("ir.kashi.tv", Hung.front(said(shell, "  mFocusedApp=ActivityRecord{7085f4a u0 ir.kashi.tv/.HomeActivity} t88}")))
        assertNull(Hung.front(said(shell, "  mFocusedApp=null"))); assertNull(Hung.front(""))
    }

    @Test fun anAnswerThatSaysNothingEndsNothing() {
        assertFalse(Hung.says("", tube, 3_000))
        assertFalse(Hung.says(said("  mCurrentFocus=null", shell), tube, 3_000))                 // it does not run
        assertFalse(Hung.says(said("  mCurrentFocus=null", shell, "ps: bad -o ETIME"), tube, 3_000))
    }
}
