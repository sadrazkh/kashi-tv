package ir.kashi.tv

import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.pow

class QrTest {
    private val url = "https://yt.be/activate?c=ABCD-EFGH"

    /**
     * What is read off a TV that shows this code [side] of its 1080 lines high, in the picture the phones
     * get. [youtube]: as YouTube draws one: dots for squares, round corners, and its sign over the middle.
     */
    private fun read(text: String, side: Int, youtube: Boolean = false, onDark: Boolean = false): String? {
        val m = Encoder.encode(text, ErrorCorrectionLevel.Q).matrix; val n = m.width; val u = side.toDouble() / n
        fun dark(x: Double, y: Double): Boolean {
            if (x < 0 || y < 0 || x >= n || y >= n) return false
            val on = m.get(x.toInt(), y.toInt()).toInt() == 1
            if (!youtube) return on
            for ((cx, cy) in listOf(3.5 to 3.5, n - 3.5 to 3.5, 3.5 to n - 3.5)) if (abs(x - cx) < 4 && abs(y - cy) < 4) {
                val d = (abs(x - cx).pow(4) + abs(y - cy).pow(4)).pow(0.25)
                return d < 1.5 || d in 2.5..3.5
            }
            val mx = abs(x - n / 2.0); val my = abs(y - n / 2.0)
            if (mx < 4.5 && my < 3.5) return mx < 3.9 && my < 2.7
            return on && hypot(x % 1 - 0.5, y % 1 - 0.5) < 0.47
        }
        fun light(px: Int, py: Int): Int {
            val x = (px - 1100) / u; val y = (py - 200) / u
            val card = x > -2 && y > -2 && x < n + 2 && y < n + 2
            return if (!card) 40 else if (dark(x, y) != onDark) 0 else 255
        }
        val points = IntArray(960 * 540) { i ->
            val x = i % 960 * 2; val y = i / 960 * 2
            val l = (light(x, y) + light(x + 1, y) + light(x, y + 1) + light(x + 1, y + 1)) / 4
            0xff shl 24 or (l shl 16) or (l shl 8) or l
        }
        return Qr.read(points, 960, 540)
    }

    @Test fun aSignInPagesCodeIsRead() { for (side in listOf(480, 300, 200)) assertEquals("$side", url, read(url, side)) }

    @Test fun soIsOneAsYoutubeDrawsIt() { for (side in listOf(485, 400, 300, 240)) assertEquals("$side", url, read(url, side, youtube = true)) }

    @Test fun soIsALightOneOnDark() = assertEquals(url, read(url, 400, onDark = true))

    @Test fun nothingElseIsTold() {
        assertNull(Qr.read(IntArray(960 * 540) { 0xff202020.toInt() }, 960, 540))
        for (text in listOf("WIFI:S:Khaneh;T:WPA;P:12345678;;", "http://yt.be/activate", "intent://x#Intent;scheme=https;end")) assertNull(text, read(text, 400))
    }

    @Test fun onlyAPlainWebAddressIsGood() {
        for (u in listOf(url, "HTTPS://YT.BE/ACTIVATE", "https://www.google.com/device?user_code=A", "https://example.ir")) assertTrue(u, Qr.good(u))
        for (u in listOf("https://yt.be@example.com/", "https://yt.be\\@example.com/", "https://localhost/", "https:///x", "https://a.ir/ b", "https://a.ir/" + "x".repeat(1000), "javascript:alert(1)", "")) assertFalse(u, Qr.good(u))
    }
}
