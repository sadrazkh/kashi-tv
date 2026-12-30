package ir.kashi.tv

import androidx.media3.common.PlaybackException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlayerTest {
    private val failed = PlaybackException.ERROR_CODE_DECODING_FAILED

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

    @Test fun aLineThatIsAwayIsWaitedFor() {
        val gone = PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
        assertNull("a file, or one that never ran", Breaks().after(gone, 0))
        val b = Breaks { true }; var now = 0L
        repeat(30) { assertEquals(5_000L, b.after(gone, now)); now += 20_000 }
        assertNull("ten minutes are enough", b.after(gone, now)); assertEquals("it was back, and went again", 5_000L, b.after(gone, now + 61_000))
        assertNull(b.after(PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS, 0)); assertEquals("and its decoder has its own", 1_000L, b.after(failed, 0))
    }
}
