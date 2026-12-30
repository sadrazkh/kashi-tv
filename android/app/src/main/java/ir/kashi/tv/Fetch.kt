package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.net.URLDecoder

/**
 * Films from links. One at a time, on from where it was left after a lost line or a power cut.
 * [proxy]: the way out by the VPN, while it is up: Kashi itself is outside of it, and a site may open only there. [took]: told of all that comes.
 * [where]: its address by now, which an archive may give anew each time it is read. [beside]: brings what belongs to it, before its first byte.
 */
class Fetch(private val films: Films, private val took: (bytes: Long, vpn: Boolean) -> Unit = { _, _ -> }, private val where: (Films.Film) -> String = { it.url },
            private val beside: (Films.Film) -> Unit = {}, private val proxy: () -> Proxy?) {
    /** What an address leads to: a film, or a page with films on it. */
    class Found(val name: String, val size: Long, val links: List<Pair<String, String>>)

    /** {id} once it is on its way, {choose} of a page, or {error}. */
    fun begin(url: String, keep: String, place: String): JSONObject {
        fun no(why: String) = JSONObject().put("error", why)
        if (Links.isYoutube(url)) return no(tx("این لینک یوتیوب است و دانلود نمی‌شود. خودش را روی تلویزیون باز کن.", "This is a YouTube link and can’t be downloaded. Open it on the TV instead."))
        var trouble = tx("به این سایت نرسیدم. لینک یا اینترنت باکس را نگاه کن.", "I couldn’t reach this site. Check the link or the box’s internet.")
        for (way in ways()) {
            val f = try { look(url, way) } catch (e: Refused) { trouble = e.why.toString(); continue } catch (e: Exception) { continue }
            if (f.links.isNotEmpty()) return JSONObject().put("choose", JSONArray(f.links.map { JSONObject().put("url", it.first).put("name", it.second) }))
            if (f.name.isEmpty()) { trouble = tx("در این صفحه لینک فیلم پیدا نشد. لینک خود فایل را بده.", "There is no film link on this page. Give the link of the file itself."); continue }
            if (Names.ending(f.name) == "m3u8") return no(tx("این پخش زنده است و دانلود نمی‌شود. «همین حالا پخش کن» را بزن.", "This is a live stream and can’t be downloaded. Tap “Play it now”."))
            if (!Names.plays(f.name)) { trouble = tx("این فیلم یا آهنگ نیست: ${f.name}", "This is not a film or a song: ${f.name}"); continue }
            val (film, inTheWay) = films.add(f.name, f.size, Films.LINK, url, keep, place)
            return if (film != null) JSONObject().put("id", film.id) else no(inTheWay!!)
        }
        return no(trouble)
    }

    /** It may be read by a phone long after. */
    private class Refused(val why: Words) : IOException(why.en)
    private fun ways(): List<Proxy> = listOfNotNull(Proxy.NO_PROXY, proxy())

    private fun look(url: String, way: Proxy): Found {
        val c = open(url, 0, "", way)
        try {
            if (c.responseCode !in 200..299) throw Refused(refusal(c.responseCode))
            val type = (c.contentType ?: "").substringBefore(';').trim().lowercase()
            val said = c.getHeaderField("Content-Disposition")
            if (type in PAGES && said?.startsWith("attachment", ignoreCase = true) != true)
                return Found("", 0, links(String(c.inputStream.use { some(it, 3_000_000) }, Charsets.UTF_8), c.url))
            return Found(nameOf(said, c.url, type), whole(c), emptyList())
        } finally { c.disconnect() }
    }

    private fun some(from: InputStream, most: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream(); val b = ByteArray(1 shl 14)
        while (out.size() < most) { val n = from.read(b); if (n < 0) break; out.write(b, 0, n) }
        return out.toByteArray()
    }

    /** How long all of it is; 0: the site does not say. */
    private fun whole(c: HttpURLConnection): Long =
        if (c.responseCode == 206) c.getHeaderField("Content-Range")?.substringAfterLast('/')?.toLongOrNull() ?: 0 else maxOf(0, c.contentLengthLong)

    /** With redirects followed here: HttpURLConnection does not go from http to https. */
    private fun open(url: String, from: Long, tag: String, way: Proxy): HttpURLConnection {
        var at = URL(url)
        repeat(8) {
            val c = at.openConnection(way) as HttpURLConnection
            c.connectTimeout = 10_000; c.readTimeout = 30_000; c.instanceFollowRedirects = false
            c.setRequestProperty("Accept-Encoding", "identity")                 // else the length is another one's
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36")
            c.setRequestProperty("Range", "bytes=$from-")
            if (tag.isNotEmpty()) c.setRequestProperty("If-Range", tag)
            if (c.responseCode !in listOf(301, 302, 303, 307, 308)) return c
            val to = c.getHeaderField("Location") ?: return c
            c.disconnect()
            at = URL(at, to)
            if (at.protocol != "http" && at.protocol != "https") throw IOException("to ${at.protocol}")
        }
        throw IOException("redirects")
    }

    private var rest = 3_000L
    private var turn = 0
    /** The film one way out was refused for already. */
    private var refused: String? = null

    /** Brings the next film, for as long as it comes; then how long to wait before the next call. Null: there is none to bring. */
    fun work(): Long? {
        val f = films.next() ?: return null
        val ways = if (f.from == Films.ARCHIVE) listOf(Proxy.NO_PROXY) else ways()          // the archive is gone to straight, as when it plays
        val before = f.got
        try {
            bring(f, ways[turn % ways.size])
            rest = 3_000L
            return 0
        } catch (e: Refused) {
            turn++
            if (ways.size == 1 || refused == f.id) { refused = null; films.stop(f, e.why) } else refused = f.id
            return 0
        }
        catch (e: Exception) {
            // the line went: the same way again if it brought something, else the other one
            if (f.got > before) rest = 3_000L else { turn++; rest = minOf(rest * 2, 60_000L) }
            return rest
        }
    }

    private fun bring(f: Films.Film, way: Proxy) {
        if (f.got == 0L) beside(f)
        val c = open(where(f), f.got, if (f.got > 0) f.tag else "", way)
        try {
            val code = c.responseCode
            if (code == 416 && f.size > 0 && f.got == f.size) return films.arrive(f)
            if (code == 416) { films.again(f); throw IOException("begun again") }
            if (code in 500..599 || code == 408 || code == 429) throw IOException("$code")
            if (code !in 200..299) throw Refused(refusal(code))
            // a link that has grown old answers with a page
            if ((c.contentType ?: "").substringBefore(';').trim().lowercase() in PAGES && f.got == 0L && !f.url.contains(".htm")) throw Refused(Words("این لینک دیگر خود فیلم نیست. یک لینک تازه بگیر.", "This link no longer leads to the film itself. Get a fresh one."))
            if (code != 206 && f.got > 0) films.again(f)            // it cannot go on in the middle
            val began = f.got
            films.told(f, whole(c), c.getHeaderField("ETag")?.takeIf { !it.startsWith("W/") } ?: c.getHeaderField("Last-Modified") ?: "")?.let { throw Refused(it) }
            if (f.got != began) throw IOException("another file")     // what comes now is the middle of it
            c.inputStream.use { from ->
                val b = ByteArray(1 shl 17)
                while (true) {
                    var n = 0
                    while (n < b.size) { val k = from.read(b, n, b.size - n); if (k < 0) break; n += k }
                    if (n > 0) took(n.toLong(), way !== Proxy.NO_PROXY)
                    if (n > 0) films.piece(f, f.got, b, n)?.let { throw Refused(it) }
                    if (films.find(f.id) == null) return                    // taken away meanwhile
                    if (f.arrived > 0) return
                    if (n < b.size) break
                }
            }
            if (f.size > 0 && f.got < f.size) throw IOException("cut off")
            if (f.got == 0L) throw Refused(Words("این فایل خالی است", "This file is empty"))
            films.arrive(f)
        } finally { c.disconnect() }
    }

    companion object {
        private val PAGES = setOf("text/html", "application/xhtml+xml")

        private fun refusal(code: Int): Words = Names.both { when (code) {
            401, 403 -> tx("سایت این فایل را نمی‌دهد (${Names.digits(code)}). شاید لینک کهنه شده یا ورود می‌خواهد.", "The site won’t give this file (${Names.digits(code)}). The link may be old, or it needs a login.")
            404, 410 -> tx("این لینک دیگر کار نمی‌کند (${Names.digits(code)}).", "This link no longer works (${Names.digits(code)}).")
            else -> tx("سایت جواب درستی نداد (${Names.digits(code)}).", "The site gave no proper answer (${Names.digits(code)}).")
        } }

        /** What the site calls it, else the end of its address; with an ending that tells what it is. */
        fun nameOf(disposition: String?, url: URL, type: String): String {
            val said = disposition.orEmpty()
            val name = (Regex("filename\\*\\s*=\\s*(?:UTF-8|utf-8)''([^;]+)").find(said)?.groupValues?.get(1)?.let(::plain)
                ?: Regex("filename\\s*=\\s*\"([^\"]+)\"|filename\\s*=\\s*([^;]+)").find(said)?.let { m -> m.groupValues[1].ifEmpty { m.groupValues[2].trim() } }?.let(::persian)
                ?: plain(url.path.trimEnd('/').substringAfterLast('/'))).trim().ifEmpty { "film" }
            if (Names.kind(name) != Names.OTHER || Names.ending(name) == "m3u8") return name
            val ending = when (type) {
                "video/x-matroska" -> "mkv"; "video/webm" -> "webm"; "video/quicktime" -> "mov"; "video/x-msvideo" -> "avi"; "video/mp2t" -> "ts"
                "audio/mpeg" -> "mp3"; "audio/mp4" -> "m4a"; "application/vnd.apple.mpegurl", "application/x-mpegurl" -> "m3u8"
                else -> if (type.startsWith("video/")) "mp4" else ""
            }
            return if (ending.isEmpty()) name else "$name.$ending"
        }

        /** Headers are read as Latin letters, whatever they were written in. */
        private fun persian(s: String): String = String(s.toByteArray(Charsets.ISO_8859_1), Charsets.UTF_8).takeIf { '\uFFFD' !in it && s.all { c -> c.code < 256 } } ?: s
        private fun plain(s: String): String = try { URLDecoder.decode(s.replace("+", "%2B"), "UTF-8") } catch (e: IllegalArgumentException) { s }

        /** The films a page has links to, each once, as (address, name). */
        fun links(html: String, base: URL, most: Int = 80): List<Pair<String, String>> =
            Regex("(?:href|src|data-src|data-url|content)\\s*=\\s*(?:\"([^\"]+)\"|'([^']+)')", RegexOption.IGNORE_CASE).findAll(html)
                .map { m -> m.groupValues[1].ifEmpty { m.groupValues[2] }.replace("&amp;", "&").trim() }
                .mapNotNull { a -> try { URL(base, a) } catch (e: Exception) { null } }
                .filter { it.protocol == "http" || it.protocol == "https" }
                .map { it.toString().substringBefore('#') to plain(it.path.substringAfterLast('/')) }
                .filter { (url, name) -> Names.kind(name) == Names.VIDEO && Links.allowed(url) }
                .distinctBy { it.first }.take(most).toList()
    }
}
