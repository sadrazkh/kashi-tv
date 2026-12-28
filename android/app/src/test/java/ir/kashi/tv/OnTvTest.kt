package ir.kashi.tv

import android.media.session.PlaybackState
import android.media.session.PlaybackState.ACTION_FAST_FORWARD
import android.media.session.PlaybackState.ACTION_SEEK_TO
import android.media.session.PlaybackState.ACTION_SKIP_TO_NEXT
import android.media.session.PlaybackState.ACTION_SKIP_TO_PREVIOUS
import android.media.session.PlaybackState.STATE_BUFFERING
import android.media.session.PlaybackState.STATE_PAUSED
import android.media.session.PlaybackState.STATE_PLAYING
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class HeardTest {
    private val now = 10_000_000L
    private fun heard(pkg: String, state: Int, since: Long = now - 1_000) = Heard(pkg, state, 0, since)
    private fun chosen(front: String?, vararg all: Heard) = Heard.choose(all.toList(), front, "kashi", now)?.pkg

    @Test fun theAppInFrontIsTheOneMeant() {
        val radio = heard("radio", STATE_PLAYING); val film = heard("film", STATE_PAUSED)
        assertEquals("film", chosen("film", radio, film))
        assertEquals("radio", chosen("settings", film, radio))
        assertEquals("radio", chosen(null, film, radio))
        assertEquals("film", chosen("film", heard("film", STATE_PAUSED), radio, heard("film", STATE_BUFFERING)))
    }

    @Test fun withNoneInFrontItIsTheOneThatPlaysThenTheOneOnItsWayThenTheLastPaused() {
        val early = heard("early", STATE_PAUSED, now - 60_000); val late = heard("late", STATE_PAUSED, now - 5_000); val coming = heard("coming", STATE_BUFFERING)
        assertEquals("late", chosen(null, early, late))
        assertEquals("coming", chosen(null, early, late, coming))
        assertEquals("a", chosen(null, coming, heard("a", STATE_PLAYING), heard("b", STATE_PLAYING)))      // as Android ranks them
        for (s in listOf(PlaybackState.STATE_FAST_FORWARDING, PlaybackState.STATE_REWINDING)) assertEquals("a", chosen(null, coming, heard("a", s)))
    }

    @Test fun onePausedLongAgoIsNotNowUnlessItIsInFront() {
        val old = heard("old", STATE_PAUSED, now - Heard.REST_MS - 1)
        assertNull(chosen(null, old)); assertNull(chosen("settings", old)); assertEquals("old", chosen("old", old))
        assertEquals("old", chosen(null, heard("old", STATE_PAUSED, now - Heard.REST_MS)))
        assertNull(chosen(null, heard("never", STATE_PAUSED, 0)))                       // it does not say since when
        assertEquals("long", chosen(null, heard("long", STATE_PLAYING, 1)))             // a film may play for hours without a word
        assertNull(chosen(null, heard("stuck", STATE_BUFFERING, 1)))
    }

    @Test fun kashisOwnAndWhatHasStoppedAreNone() {
        assertNull(chosen("kashi", heard("kashi", STATE_PLAYING)))
        for (s in listOf(PlaybackState.STATE_NONE, PlaybackState.STATE_STOPPED, PlaybackState.STATE_ERROR)) assertNull(chosen("a", heard("a", s)))
        assertNull(chosen(null))
    }

    @Test fun whereItIsNow() {
        fun at(state: Int, at: Long, since: Long, speed: Float = 1f, length: Long = 0) = Heard("a", state, at, since, speed, length = length).at(now)
        assertEquals(65_000, at(STATE_PLAYING, 60_000, now - 5_000))
        assertEquals(70_000, at(STATE_PLAYING, 60_000, now - 5_000, 2f))
        assertEquals(50_000, at(PlaybackState.STATE_REWINDING, 60_000, now - 5_000, -2f)); assertEquals(0, at(PlaybackState.STATE_REWINDING, 1_000, now - 5_000, -2f))
        assertEquals(60_000, at(STATE_PAUSED, 60_000, now - 5_000)); assertEquals(60_000, at(STATE_BUFFERING, 60_000, now - 5_000))
        assertEquals(62_000, at(STATE_PLAYING, 60_000, now - 5_000, length = 62_000))
        assertEquals(60_000, at(STATE_PLAYING, 60_000, 0)); assertEquals(60_000, at(STATE_PLAYING, 60_000, now + 5_000))
        assertEquals(0, at(STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, now - 5_000))
        assertEquals(3 * 3_600_000L + 5_000, at(STATE_PLAYING, 3 * 3_600_000L, now - 5_000))
    }

    @Test fun whatTheButtonsMayDo() {
        fun heard(actions: Long, at: Long = 60_000, length: Long = 100_000) = Heard("a", STATE_PAUSED, at, now, 1f, actions, length = length)
        assertEquals(listOf("toggle"), heard(0).can)                                    // many say nothing at all
        assertEquals(listOf("toggle", "seek", "next", "prev"), heard(ACTION_SEEK_TO or ACTION_SKIP_TO_NEXT or ACTION_SKIP_TO_PREVIOUS).can)
        assertEquals(listOf("toggle", "by"), heard(ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND).can); assertEquals(listOf("toggle"), heard(ACTION_FAST_FORWARD).can)
        val seeks = heard(ACTION_SEEK_TO)
        assertEquals(70_000L, seeks.by(10_000, now)); assertEquals(0L, seeks.by(-90_000, now)); assertEquals(99_000L, seeks.by(90_000, now))
        assertEquals(150_000L, heard(ACTION_SEEK_TO, length = 0).by(90_000, now))
        assertNull(heard(ACTION_FAST_FORWARD).by(10_000, now)); assertNull(heard(ACTION_SEEK_TO, at = PlaybackState.PLAYBACK_POSITION_UNKNOWN).by(10_000, now))
    }
}

class KeptTest {
    @Volatile private var now = 0L
    private val looks = AtomicInteger()
    private fun soon(what: () -> Boolean) = assertTrue((0..400).any { what().also { ok -> if (!ok) Thread.sleep(5) } })

    @Test fun theLastAnswerIsGivenAtOnceAndTheNextOneLookedForBeside() {
        val kept = Kept({ now }) { looks.incrementAndGet() }
        assertNull(kept.get()); soon { kept.get() == 1 }
        now = Kept.FRESH_MS - 1; repeat(5) { assertEquals(1, kept.get()) }; assertEquals(1, looks.get())
        now = Kept.FRESH_MS; assertEquals(1, kept.get()); soon { kept.get() == 2 }
        assertEquals(3, kept.fresh()); assertEquals(3, kept.get())
        now += Kept.OLD_MS; assertNull(kept.get()); soon { kept.get() == 4 }
    }

    @Test fun aLookThatFailsIsNotTheLastOne() {
        val kept = Kept({ now }) { if (looks.incrementAndGet() < 3) throw IllegalStateException("gone") else "there" }
        soon { kept.get() == "there" }
    }
}

class AccessTest {
    @Test fun aServiceIsAddedToThoseOfOthers() {
        val me = "ir.kashi.tv/ir.kashi.tv.RemoteKeys"
        for (none in listOf(null, "", "null")) assertEquals(me, Access.joined(none, me))
        assertEquals("a/a.B:$me", Access.joined("a/a.B", me))
        for (has in listOf(me, "a/a.B:$me", "$me:a/a.B")) assertEquals(has, Access.joined(has, me))
    }

    @Test fun whatIsTurnedOffOnPurposeIsNotPutBackAndWhatAStartTookIs() {
        val had = Had(setOf("keys")); val a = setOf("keys", "now")
        assertTrue(had.look(a, 0)); assertEquals(a, had.all); assertTrue(!had.look(a, 20_000))
        // a power cut right after it: that was the start's doing, as far as anyone can tell
        assertTrue(!had.look(setOf("now"), 40_000)); assertTrue(!had.look(setOf("now"), 40_000 + Had.MEANT_MS - 1)); assertEquals(a, had.all)
        assertTrue(!had.look(a, 110_000)); assertTrue(!had.look(setOf("now"), 120_000)); assertTrue(!had.look(setOf("now"), 170_000))
        assertTrue(had.look(setOf("now"), 180_000)); assertEquals(setOf("now"), had.all)
        assertTrue(had.look(a, 200_000)); assertEquals(a, had.all)
        val after = Had(a); assertTrue(!after.look(emptySet(), 0)); assertTrue(!after.look(emptySet(), 900_000)); assertEquals(a, after.all)
    }

    @Test fun anEmptyPageOfTheTvIsNone() {
        assertTrue(Access.empty("com.android.tv.settings.EmptyStubActivity"))
        assertTrue(!Access.empty("com.android.tv.settings.device.apps.specialaccess.ExternalSourcesActivity"))
    }
}
