package ir.kashi.tv

import fi.iki.elonen.NanoHTTPD
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.GZIPOutputStream

/**
 * The phone's page and its requests, on the home network only. The relay's come by Away instead. [home]: told of the bytes that went between
 * a phone at home and the box, which are no internet. [stamp]: another one with each Kashi, as the page is then; empty: nobody keeps anything of it.
 */
class WebServer(port: Int, private val api: Api, private val home: (Long) -> Unit = {}, private val stamp: String = "", private val asset: (String) -> InputStream?) : NanoHTTPD(port) {
    /** Each piece goes at once: held back to fill a packet, the end of every picture would wait for the phone's "got it". */
    override fun createClientHandler(s: Socket, from: InputStream): ClientHandler {
        runCatching { s.tcpNoDelay = true }
        return super.createClientHandler(s, from)
    }

    /** NanoHTTPD sends what it packs in hundreds of scraps, each a packet of its own: slower at home than the thing itself, and work for the box. */
    override fun useGzipWhenAccepted(r: Response): Boolean = false

    override fun serve(s: IHTTPSession): Response {
        if (!isHome(s.remoteIpAddress)) return text(403, "home network only")
        return try {
            val tell: (Long) -> Unit = if (FAR in s.headers) { _ -> } else home
            (if (s.uri.startsWith("/api/")) serveApi(s, tell) else serveFile(s.uri, s.headers, s.parameters["k"]?.firstOrNull())).apply { data = Part(data, Long.MAX_VALUE, tell) }
        } catch (e: Exception) {
            text(500, "error")
        } catch (e: OutOfMemoryError) {
            text(500, "error")                             // for one request too many the TV's own screen is not to go
        }
    }

    private fun serveApi(s: IHTTPSession, tell: (Long) -> Unit): Response {
        val token = s.headers["authorization"]?.removePrefix("Bearer ")
        if (s.uri == "/api/install/file") {
            if (s.method != Method.POST) return text(404, "not found")
            val file = Part(s.inputStream, s.headers["content-length"]?.toLongOrNull() ?: 0, tell)
            val r = api.installFile(token, file, file.left, s.parameters["lang"]?.firstOrNull())
            // refused before its end, the file is still taken in: a phone busy sending does not hear the answer
            val b = ByteArray(1 shl 16)
            while (file.read(b) > 0) { }
            return reply(r)
        }
        // without a key nothing of it is kept, but it is read to its end: a phone busy sending does not hear the answer
        val known = s.uri in Api.OPEN || api.knows(token)
        val body = if (s.method == Method.POST) readBody(s, known, tell) ?: return text(413, "too large").apply { addHeader("Connection", "close") } else ByteArray(0)
        // the link says it of a phone in another city, whose requests come from this box itself
        val query = s.parameters.mapValues { it.value.firstOrNull() ?: "" } + if (FAR in s.headers) mapOf(Api.OUTSIDE to "1") else emptyMap()
        return reply(api.handle(s.method.name, s.uri, query, token, body))
    }

    /** The next [left] bytes of a stream that goes on after them. [tell]: of each part of it as it goes, for a large one takes its time. */
    private class Part(from: InputStream, var left: Long, private val tell: (Long) -> Unit) : FilterInputStream(from) {
        override fun read(): Int = if (left <= 0) -1 else super.read().also { if (it >= 0) { left--; tell(1) } }
        override fun read(b: ByteArray, off: Int, len: Int): Int =
            if (left <= 0) -1 else super.read(b, off, minOf(len.toLong(), left).toInt()).also { if (it > 0) { left -= it; tell(it.toLong()) } }
    }

    private fun reply(r: Api.Reply): Response {
        return newFixedLengthResponse(status(r.status), r.type, ByteArrayInputStream(r.body), r.body.size.toLong())
            .apply { addHeader("Cache-Control", "no-store") }
    }

    /** Read here rather than by parseBody, which takes a JSON body without a charset for ASCII and loses Persian. */
    private fun readBody(s: IHTTPSession, keep: Boolean, tell: (Long) -> Unit): ByteArray? {
        val size = s.headers["content-length"]?.toIntOrNull() ?: 0
        if (size < 0 || size > when (s.uri) { "/api/photo" -> MAX_PHOTO; "/api/films/piece", "/api/files/piece", "/api/backup/piece", "/api/voice/piece" -> Films.MAX_PIECE; else -> MAX_BODY }) return null
        val from = Part(s.inputStream, size.toLong(), tell)
        if (!keep) { val b = ByteArray(8192); while (from.read(b) > 0) { }; return ByteArray(0) }
        val b = ByteArray(size)
        var at = 0
        while (at < size) {
            val n = from.read(b, at, size - at)
            if (n < 0) break
            at += n
        }
        return if (at == size) b else b.copyOf(at)
    }

    private val mark = if (stamp.isEmpty()) null else "W/\"$stamp\""
    /** What is written, packed once and in one piece: a quarter of the way for a phone, and no more work for the box after the first one. */
    private val packed = ConcurrentHashMap<String, ByteArray>()
    private fun pack(name: String, bytes: ByteArray): ByteArray = packed.getOrPut(name) { ByteArrayOutputStream(bytes.size / 3).also { o -> GZIPOutputStream(o).use { it.write(bytes) } }.toByteArray() }

    /** The page names its scripts and styles by this very Kashi ("app.js?k=…"): a phone that has them need not even ask, and after an update they are others. */
    private fun named(html: ByteArray): ByteArray = if (stamp.isEmpty()) html else PART.replace(String(html)) { "${it.groupValues[1]}?k=$stamp\"" }.toByteArray()

    /** A browser asks for the page anew with every opening of it, and for what has no [k]. What it has from this very Kashi is not sent again, nor read. */
    private fun serveFile(uri: String, asks: Map<String, String>, k: String?): Response {
        val name = when (uri) { "/" -> "index.html"; "/l" -> "link.html"; else -> uri.trimStart('/') }
        if (!NAME.matches(name)) return text(404, "not found")
        if (mark != null && asks["if-none-match"]?.contains(mark) == true) return newFixedLengthResponse(status(304), null, ByteArrayInputStream(ByteArray(0)), 0).apply { addHeader("ETag", mark); addHeader("Cache-Control", "no-cache") }
        val packs = name.substringAfterLast('.') in WRITTEN && asks["accept-encoding"]?.contains("gzip") == true
        val bytes = (if (packs) packed[name] else null) ?: asset(name)?.use { it.readBytes() }?.let { if (name.endsWith(".html")) named(it) else it }?.let { if (packs) pack(name, it) else it } ?: return text(404, "not found")
        val type = when (name.substringAfterLast('.')) {
            "html" -> "text/html; charset=utf-8"
            "js" -> "text/javascript; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "json" -> "application/manifest+json"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "ttf" -> "font/ttf"
            else -> "text/plain; charset=utf-8"
        }
        return newFixedLengthResponse(Response.Status.OK, type, ByteArrayInputStream(bytes), bytes.size.toLong())
            .apply {
                addHeader("Cache-Control", if (mark != null && k == stamp && !name.endsWith(".html")) "max-age=31536000, immutable" else if (type == "font/ttf") "max-age=604800" else "no-cache")
                if (mark != null) addHeader("ETag", mark)
                if (packs) addHeader("Content-Encoding", "gzip")
                if (name.substringAfterLast('.') in WRITTEN) addHeader("Vary", "Accept-Encoding")
            }
    }

    private fun text(code: Int, t: String): Response = newFixedLengthResponse(status(code), MIME_PLAINTEXT, t)

    private fun status(code: Int): Response.IStatus = object : Response.IStatus {
        override fun getRequestStatus() = code
        override fun getDescription() = "$code " + when (code) {
            200 -> "OK"; 304 -> "Not Modified"; 400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"
            404 -> "Not Found"; 409 -> "Conflict"; 413 -> "Payload Too Large"; 423 -> "Locked"; else -> "Error"
        }
    }

    companion object {
        /** The link has it on what comes from a phone in another city. */
        private const val FAR = "x-far"
        private const val MAX_BODY = 64 * 1024
        private const val MAX_PHOTO = 3 * 1024 * 1024
        private val NAME = Regex("[a-z0-9_-]+(\\.[a-z0-9]+)+")
        /** A script or a style in the page, up to the end of its name. */
        private val PART = Regex("((?:src|href)=\"[a-z0-9_-]+\\.(?:js|css))\"")
        /** Files of letters: these pack well, and pictures and the font are packed already. */
        private val WRITTEN = setOf("html", "js", "css", "json")

        /** A home address: private ranges, link-local and this box itself. */
        fun isHome(ip: String?): Boolean = try {
            val a = InetAddress.getByName(ip ?: "")
            val b = a.address
            ip!!.isNotEmpty() && (a.isLoopbackAddress || a.isSiteLocalAddress || a.isLinkLocalAddress ||
                (b.size == 16 && (b[0].toInt() and 0xfe) == 0xfc))   // fc00::/7
        } catch (e: Exception) { false }
    }
}
