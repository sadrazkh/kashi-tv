package ir.kashi.tv

import ir.kashi.tv.HomeKeeper.Front
import ir.kashi.tv.HomeKeeper.Step
import ir.kashi.tv.HomeKeeper.Wait
import ir.kashi.tv.HomeKeeper.Wish
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeKeeperTest {
    private var keeper = HomeKeeper()
    private var ms = 0L
    private var comes = 7
    private var heard = 0L
    /** The box has just come up, and Kashi was not there yet. */
    private fun fresh() { keeper = HomeKeeper(fresh = true); ms = 0; comes = 0; heard = 0 }
    private fun step(front: Front, after: Long = 1_000, used: Boolean = false, playing: Boolean = false, way: Boolean = true): Step {
        ms += after
        return keeper.next(HomeKeeper.Now(ms, front, used, playing, way, comes, heard))
    }

    @Test fun kashiComesOverTheBoxesOwnLauncherAtOnce() {
        assertEquals(Step.COME, step(Front.LAUNCHER, 0))
        assertEquals(Step.WAIT, step(Front.LAUNCHER))               // on its way
        assertEquals(Step.WAIT, step(Front.KASHI)); assertEquals(0, keeper.covered)
    }

    @Test fun whatDidNotWorkIsTriedAgainUntilTheTwoMinutesAreOver() {
        val tries = (0..125).count { step(Front.UNKNOWN) == Step.COME }
        assertEquals(24, tries)
        assertEquals(Step.DONE, step(Front.UNKNOWN))
    }

    @Test fun aWayThatIsReadyLateIsTakenThen() {
        repeat(40) { assertEquals(Step.WAIT, step(Front.LAUNCHER, way = false)) }
        assertEquals(Step.COME, step(Front.LAUNCHER))
    }

    @Test fun aLauncherThatComesLateIsComeOverAgainAndOneThatInsistsIsLeft() {
        repeat(HomeKeeper.BACK + 1) {
            assertEquals(Step.COME, step(Front.LAUNCHER, HomeKeeper.AGAIN_MS))
            assertEquals(Step.WAIT, step(Front.KASHI))
        }
        assertEquals(Step.DONE, step(Front.LAUNCHER, HomeKeeper.AGAIN_MS)); assertEquals(4, keeper.covered)
    }

    @Test fun aLauncherThatIsBackBeforeAnybodyLooksCountsToo() {
        repeat(HomeKeeper.BACK + 1) { assertEquals(Step.COME, step(Front.LAUNCHER, HomeKeeper.AGAIN_MS)); comes++ }
        assertEquals(Step.DONE, step(Front.LAUNCHER, HomeKeeper.AGAIN_MS)); assertEquals(4, keeper.covered)
    }

    @Test fun whatCannotBeSeenIsComeOverOnceAtMost() {
        assertEquals(Step.COME, step(Front.UNKNOWN)); assertEquals(Step.WAIT, step(Front.KASHI))
        assertEquals(Step.WAIT, step(Front.UNKNOWN)); assertEquals(Step.COME, step(Front.UNKNOWN, HomeKeeper.AGAIN_MS)); assertEquals(Step.WAIT, step(Front.KASHI))
        assertEquals(Step.DONE, step(Front.UNKNOWN, HomeKeeper.AGAIN_MS))
    }

    @Test fun nothingOfSomebodysIsComeOver() {
        assertEquals(Step.WAIT, step(Front.APP)); assertEquals(Step.WAIT, step(Front.LAUNCHER, playing = true))
        assertEquals(Step.COME, step(Front.LAUNCHER)); assertEquals(Step.WAIT, step(Front.KASHI))
        // a question of Android's, and an app that was opened from somewhere else
        assertEquals(Step.WAIT, step(Front.QUESTION, 20_000)); assertEquals(Step.WAIT, step(Front.APP, 20_000)); assertEquals(0, keeper.covered)
        assertEquals(Step.DONE, step(Front.LAUNCHER, used = true))
    }

    @Test fun whatTheBoxItselfOpenedAtItsStartIsComeOverOnce() {
        fresh(); assertEquals(Step.COME, step(Front.APP, 0)); assertEquals(Step.WAIT, step(Front.APP))               // a welcome of the maker's; Kashi is on its way
        assertEquals(Step.COME, step(Front.APP, HomeKeeper.AGAIN_MS)); comes++; assertEquals(Step.WAIT, step(Front.KASHI))
        repeat(20) { assertEquals(Step.WAIT, step(Front.APP, HomeKeeper.AGAIN_MS)) }; assertEquals(0, keeper.covered)          // the next one is somebody's
    }

    @Test fun anAppIsSomebodysOnceThereWasSomethingToOpenItWith() {
        fresh(); assertEquals(Step.WAIT, step(Front.LAUNCHER, way = false)); repeat(20) { assertEquals(Step.WAIT, step(Front.APP, HomeKeeper.AGAIN_MS)) }; assertEquals(Wait.APP, keeper.wait)
        fresh(); comes = 1; assertEquals(Step.WAIT, step(Front.APP))                                                // Kashi was there before anybody looked
        fresh(); assertEquals(Step.WAIT, step(Front.APP, playing = true)); assertEquals(Wait.SOUND, keeper.wait)    // something is being watched
        fresh(); assertEquals(Step.DONE, step(Front.APP, used = true))
    }

    @Test fun aLauncherThatPlaysSomethingByItselfDoesNotKeepKashiAway() {
        fresh(); assertEquals(Step.COME, step(Front.LAUNCHER, playing = true)); assertEquals(Step.WAIT, step(Front.UNKNOWN, HomeKeeper.AGAIN_MS, playing = true))
    }

    @Test fun theTwoMinutesBeginWithAndroidsOwnWord() {
        fresh(); assertEquals(Step.COME, step(Front.LAUNCHER)); assertEquals(Step.WAIT, step(Front.KASHI)); heard = 60_000
        assertEquals(Step.COME, step(Front.LAUNCHER, 150_000)); assertEquals(Step.WAIT, step(Front.KASHI)); assertEquals(Step.DONE, step(Front.LAUNCHER, 30_000))
    }

    @Test fun whatCameOverItBeforeAndroidsOwnWordIsNotHeldAgainstAnybody() {
        fun over() { assertEquals(Step.COME, step(Front.UNKNOWN, HomeKeeper.AGAIN_MS)); assertEquals(Step.WAIT, step(Front.KASHI)) }
        fresh(); over(); over(); heard = ms; assertEquals(Step.WAIT, step(Front.KASHI)); over(); assertEquals(2, keeper.covered)
        assertEquals(Step.DONE, step(Front.UNKNOWN, HomeKeeper.AGAIN_MS))
    }

    @Test fun itSaysWhatItWaitsFor() {
        fun why(front: Front, playing: Boolean = false, way: Boolean = true): Wait? { step(front, playing = playing, way = way); return keeper.wait }
        fresh(); assertEquals(Wait.WAY, why(Front.LAUNCHER, way = false)); assertEquals(Wait.APP, why(Front.APP, way = false)); assertEquals(Wait.SOUND, why(Front.UNKNOWN, playing = true))
        assertEquals(Wait.COMING, why(Front.LAUNCHER)); assertEquals(Wait.COMING, why(Front.LAUNCHER)); assertEquals(null, why(Front.KASHI))
    }

    @Test fun theTvAsksForWhatThisBoxNeeds() {
        assertEquals(Wish.HOME, HomeKeeper.wish(home = false, keys = false, first = true, opens = true))
        // its own launcher is ranked above any other: to be chosen would change nothing
        assertEquals(Wish.OVER, HomeKeeper.wish(home = false, keys = false, first = false, opens = false))
        assertEquals(Wish.NOTHING, HomeKeeper.wish(home = false, keys = false, first = false, opens = true))
        assertEquals(Wish.NOTHING, HomeKeeper.wish(home = true, keys = false, first = true, opens = false))
        assertEquals(Wish.NOTHING, HomeKeeper.wish(home = false, keys = true, first = true, opens = false))
    }

    @Test fun aLauncherThatInsistsIsLeftAloneForAWhile() {
        val p = Patience(times = 3, ms = 10_000)
        assertTrue(p.may(0) && p.may(1_000) && p.may(2_000)); assertFalse(p.may(3_000)); assertFalse(p.may(9_999))
        assertTrue(p.may(10_000)); assertFalse(p.may(10_500)); assertTrue(p.may(11_000))
    }
}

class StartsTest {
    private var saved: String? = null
    private var elapsed = 20_000L
    private fun starts(boot: String = "7") = Starts(saved, { saved = it }, boot) { elapsed }

    @Test fun theFirstOfEachIsKept() {
        val s = starts(); assertEquals("{}", s.json().toString())
        s.told("android.intent.action.BOOT_COMPLETED", 19_000); elapsed = 24_000; s.came("over"); elapsed = 60_000; s.came("hand"); s.covered(1)
        val o = starts().json()                                     // Kashi was stopped meanwhile and started again
        assertEquals("BOOT_COMPLETED", o.getString("by")); assertEquals(19_000, o.getLong("told")); assertEquals(24_000, o.getLong("came"))
        assertEquals("over", o.getString("way")); assertEquals(1, o.getInt("covered"))
    }

    @Test fun itSaysWhichPartTookLong() {
        elapsed = 21_000; val s = starts(); assertTrue(s.early); s.told("RemoteKeys", 20_000, began = 18_000); assertFalse(s.early); assertFalse("told of before this process came", starts().early)
        s.waits("way", "launcher"); elapsed = 25_000; s.waits("way", "app"); s.waits("app", "app"); elapsed = 27_000; s.waits("way", "launcher"); elapsed = 28_000; s.booted(28_000)
        elapsed = 29_000; s.booted(29_000); assertEquals("while it goes on", 6_000, s.json().getJSONObject("waited").getLong("way"))
        s.waits("coming", "launcher"); elapsed = 30_500; s.came("keys"); elapsed = 40_000; s.waits("app", "app")
        val o = starts().json(); assertEquals(listOf(6_000L, 2_000L, 1_500L), listOf("way", "app", "coming").map { o.getJSONObject("waited").getLong(it) })
        assertEquals("18000 20000 RemoteKeys 28000 launcher 30500", listOf("began", "told", "by", "booted", "front", "came").joinToString(" ") { o.get(it).toString() })
    }

    @Test fun aServiceThatComesLongAfterTheStartWasTurnedOnByHand() {
        elapsed = Starts.EARLY_MS - 1; assertTrue(starts().early); elapsed = Starts.EARLY_MS; assertFalse(starts().early)
        elapsed = 20_000; starts().told("a.BOOT_COMPLETED", 19_000); assertFalse(starts().early); assertTrue(starts(boot = "8").early)
    }

    @Test fun anotherStartIsAnotherStory() {
        starts().run { told("a.B", 19_000); came("over"); answer() }
        assertTrue(starts().answered.value)
        assertEquals("{}", starts(boot = "8").json().toString()); assertFalse(starts(boot = "8").answered.value)
        elapsed = 5_000; assertEquals("{}", starts().json().toString())          // a box that does not count them
    }

    @Test fun aStartOutOfASleepIsOneToo() {
        val s = starts(); s.told("a.BOOT_COMPLETED", 19_000); s.came("over"); s.answer()
        elapsed = 900_000; s.told("a.QUICKBOOT_POWERON", 899_000, quick = true); s.came("keys")
        assertEquals("""["QUICKBOOT_POWERON",0,1000,"keys"]""", s.json().run { org.json.JSONArray(listOf(get("by"), get("told"), get("came"), get("way"))).toString() })
        assertFalse(s.answered.value)
    }
}
