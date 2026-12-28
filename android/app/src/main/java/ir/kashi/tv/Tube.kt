package ir.kashi.tv

import android.content.Context
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL

/** YouTube on the phones. [open]: puts an address on the TV, or says what is in the way. */
class Tube(ctx: Context, open: (String) -> String?) : YouTube by TubeBox(File(ctx.filesDir, "youtube.json"), File(ctx.cacheDir, "youtube"), TubePrefs(ctx), TubeWeb(ctx), open)

/** The app's own: no other app reads them, and no backup takes them along (allowBackup in the manifest). */
private class TubePrefs(ctx: Context) : TubeBox.Kept {
    private val prefs by lazy { ctx.getSharedPreferences("youtube", Context.MODE_PRIVATE) }
    override fun get(name: String): String? = prefs.getString(name, null)
    override fun put(name: String, value: String?) = prefs.edit().putString(name, value).apply()
}

/**
 * Android keeps Kashi's own traffic outside of the VPN. While that is on, YouTube is asked through its local door, as the
 * live TV asks (LiveWay): waited for while it comes up, and never gone around. The door's password is given by the VPN
 * itself, in this process.
 */
private class TubeWeb(ctx: Context) : TubeBox.Web {
    private val ways = LiveWay.Ways({ LiveWay.own(ctx) }, 6_000)

    override fun get(url: String, key: String?, end: Long): TubeBox.Page {
        fun left() = ((end - System.nanoTime()) / 1_000_000).toInt().also { if (it <= 0) throw SocketTimeoutException() }
        val at = URL(url); val c = at.openConnection(ways.of(at)) as HttpURLConnection
        try {
            c.instanceFollowRedirects = false; c.connectTimeout = minOf(left(), 8_000); c.readTimeout = minOf(left(), 10_000)
            c.setRequestProperty("User-Agent", "Kashi")
            if (key != null) c.setRequestProperty("X-Goog-Api-Key", key)
            val code = c.responseCode
            if (code in 300..399) return TubeBox.Page(code, ByteArray(0), c.getHeaderField("Location") ?: "")
            val out = ByteArrayOutputStream()
            (if (code < 400) c.inputStream else c.errorStream)?.use { from ->
                val b = ByteArray(1 shl 14)
                while (out.size() < 4 shl 20) { val n = from.read(b); if (n < 0) break; out.write(b, 0, n); left() }
            }
            return TubeBox.Page(code, out.toByteArray())
        } finally { c.disconnect() }
    }
}
