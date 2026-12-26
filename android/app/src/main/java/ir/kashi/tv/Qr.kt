package ir.kashi.tv

import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

/** The QR code an app shows on the TV, mostly to be signed in to with a phone: read off the picture the phones get, so that nobody has to scan it. */
object Qr {
    /** The web address in it; null: there is no code in this picture, or it is something else. [points]: as a Bitmap gives them. */
    fun read(points: IntArray, w: Int, h: Int): String? {
        val seen = RGBLuminanceSource(w, h, points)
        return (code(seen) ?: code(seen.invert()))?.trim()?.takeIf(::good)      // some draw it light on dark
    }

    private fun code(s: LuminanceSource): String? =
        try { QRCodeReader().decode(BinaryBitmap(HybridBinarizer(s)), mapOf(DecodeHintType.TRY_HARDER to true)).text } catch (e: ReaderException) { null }

    /** Whoever made what is on the TV made this too: https only, and nothing before its host that looks like another. */
    fun good(url: String): Boolean = url.length <= 1000 && ADDRESS.matches(url)
    private val ADDRESS = Regex("^https://[^\\s/?#@\\\\]+\\.[^\\s/?#@\\\\]+([/?#]\\S*)?$", RegexOption.IGNORE_CASE)
}
