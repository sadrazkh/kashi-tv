package ir.kashi.tv

import fi.iki.elonen.NanoHTTPD
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.InetAddress

/** The phone's page and its requests, on the home network only. */
class WebServer(port: Int, private val api: Api, private val asset: (String) -> InputStream?) : NanoHTTPD(port) {
    override fun serve(s: IHTTPSession): Response {
        if (!isHome(s.remoteIpAddress)) return text(403, "home network only")
        return try {
            if (s.uri.startsWith("/api/")) serveApi(s) else serveFile(s.uri)
        } catch (e: Exception) {
            text(500, "error")
        }
    }

    private fun serveApi(s: IHTTPSession): Response {
        val body = if (s.method == Method.POST) readBody(s) ?: return text(413, "too large") else ""
        val query = s.parameters.mapValues { it.value.firstOrNull() ?: "" }
        val token = s.headers["authorization"]?.removePrefix("Bearer ")
        val r = api.handle(s.method.name, s.uri, query, token, body)
        return newFixedLengthResponse(status(r.status), r.type, ByteArrayInputStream(r.body), r.body.size.toLong())
            .apply { addHeader("Cache-Control", "no-store") }
    }

    /** Read here rather than by parseBody, which takes a JSON body without a charset for ASCII and loses Persian. */
    private fun readBody(s: IHTTPSession): String? {
        val size = s.headers["content-length"]?.toIntOrNull() ?: 0
        if (size < 0 || size > MAX_BODY) return null
        val b = ByteArray(size)
        var at = 0
        while (at < size) {
            val n = s.inputStream.read(b, at, size - at)
            if (n < 0) break
            at += n
        }
        return String(b, 0, at, Charsets.UTF_8)
    }

    private fun serveFile(uri: String): Response {
        val name = uri.trimStart('/').ifEmpty { "index.html" }
        if (!Regex("[a-z0-9_-]+(\\.[a-z0-9]+)+").matches(name)) return text(404, "not found")
        val bytes = asset(name)?.use { it.readBytes() } ?: return text(404, "not found")
        val type = when (name.substringAfterLast('.')) {
            "html" -> "text/html; charset=utf-8"
            "js" -> "text/javascript; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "json" -> "application/manifest+json"
            "png" -> "image/png"
            "ttf" -> "font/ttf"
            else -> "text/plain; charset=utf-8"
        }
        return newFixedLengthResponse(Response.Status.OK, type, ByteArrayInputStream(bytes), bytes.size.toLong())
            .apply { addHeader("Cache-Control", if (type == "font/ttf") "max-age=604800" else "no-cache") }
    }

    private fun text(code: Int, t: String): Response = newFixedLengthResponse(status(code), MIME_PLAINTEXT, t)

    private fun status(code: Int): Response.IStatus = object : Response.IStatus {
        override fun getRequestStatus() = code
        override fun getDescription() = "$code " + when (code) {
            200 -> "OK"; 400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"
            404 -> "Not Found"; 409 -> "Conflict"; 413 -> "Payload Too Large"; else -> "Error"
        }
    }

    companion object {
        private const val MAX_BODY = 64 * 1024

        /** A home address: private ranges, link-local and this box itself. */
        fun isHome(ip: String?): Boolean = try {
            val a = InetAddress.getByName(ip ?: "")
            val b = a.address
            ip!!.isNotEmpty() && (a.isLoopbackAddress || a.isSiteLocalAddress || a.isLinkLocalAddress ||
                (b.size == 16 && (b[0].toInt() and 0xfe) == 0xfc))   // fc00::/7
        } catch (e: Exception) { false }
    }
}
