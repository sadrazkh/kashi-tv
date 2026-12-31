package ir.kashi.tv

import androidx.media3.common.PlaybackException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlayerTest {
    private val failed = PlaybackException.ERROR_CODE_DECODING_FAILED

    /** A film that is waited for is looked at twice a second. */
    @Test fun whatHangsIsBegunAnew() {
        val s = Stuck(); var now = 5_000L; var bytes = 0L
        /** The seconds until it is begun anew, null: not within [most]. */
        fun wait(most: Int, waiting: Boolean = true, comes: () -> Unit = {}): Int? { for (n in 1..most * 2) { now += 500; comes(); if (s.look(waiting, listOf(bytes, 70_000L), now)) return n / 2 }; return null }
        assertNull("a film that plays", wait(60, waiting = false))
        assertEquals(10, wait(30)); assertEquals("a server may need its while", 20, wait(30)); assertEquals(40, wait(60)); assertNull("and then it is the player's own to find out", wait(600))
        s.runs(); assertEquals("it did play in between", 10, wait(30))
        s.runs(); assertNull("a slow line is none that hangs", wait(300) { if (now % 9_000 == 0L) bytes += 1_000 }); bytes++; assertEquals("but one that stops is", 10, wait(30))
        s.runs(); wait(8); s.look(false, 0, now); assertEquals("counted from when it is waited for", 10, wait(30))
    }

    @Test fun aDecoderThatFailsNowAndThenIsNoEndOfTheFilm() {
        val b = Breaks()
        assertEquals(1_000L, b.after(failed, 0))
        assertEquals(2_000L, b.after(PlaybackException.ERROR_CODE_DECODER_INIT_FAILED, 1_200))
        assertEquals(3_000L, b.after(PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED, 3_500))
        assertNull(b.after(failed, 7_000))
        assertNull(b.after(failed, 60_000))                     // the minute counts from the last one
        assertEquals(1_000L, b.after(failed, 121_000))
    }

    @Test fun whatTheBoxDoesNotKnowOrCannotReadIsSaidAtOnce() {
        val b = Breaks()
        for (c in listOf(PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES,
            PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND, PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED)) assertNull(b.after(c, 0))
        assertEquals(1_000L, b.after(failed, 0))
    }

    @Test fun whatIsLiveGoesOnWhereItIsByNow() {
        assertEquals(1_000L, Breaks().after(PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW, 0))
    }

    @Test fun aLineThatIsAwayIsWaitedFor() {
        val gone = PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
        assertNull("a file, or one that never ran", Breaks().after(gone, 0))
        val b = Breaks { true }; var now = 7_000L
        repeat(3) { assertEquals(5_000L, b.after(gone, now)); now += 20_000 }
        repeat(28) { assertEquals("now and then", 15_000L, b.after(gone, now)); now += 30_000 }
        assertNull("a quarter of an hour is enough", b.after(gone, now)); b.runs(); assertEquals("it was back, and went again", 5_000L, b.after(gone, now + 1_000))
        b.runs(); assertEquals("a server that hung up in the middle", 5_000L, b.after(PlaybackException.ERROR_CODE_IO_UNSPECIFIED, now + 2_000))
        assertNull(b.after(PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS, 0)); assertEquals("and its decoder has its own", 1_000L, b.after(failed, 0))
    }
}
