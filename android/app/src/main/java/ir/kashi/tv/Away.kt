package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URL
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * The box's end of the relay (relay/server.js), for a phone in another city. Nobody can reach into the
 * home, so the box asks the relay for the phones' requests and answers each one. The requests are those
 * of the home network, checked by the same Api — but pairing by the TV's six digits needs the TV before
 * one's eyes: from here only an invitation pairs.
 *
 * The phones' app only has itself introduced here ([line], Link.call), and then speaks with this box by a
 * line of its own that the relay cannot read. Where no such line comes about, what it asks comes here locked ([Sealed]).
 */
class Away(private val api: Api, private val secret: String, private val line: (JSONObject) -> List<String>? = { null }) {
    /** An empty [key]: a relay for everybody, that wants none. */
    data class Place(val url: String, val key: String)

    /** Whether the last word with the relay went well. */
    @Volatile var up = false
    /** It takes an answer as it is; one from before 0.4 wants it in JSON, a third larger. */
    @Volatile private var raw = false
    /** What it calls itself; empty: one from before 0.8. */
    @Volatile var version = ""
        private set
    /** It can tell the phones when nothing is heard of this box; one from before 0.15 cannot. */
    @Volatile var watches = false
        private set
    /** Phone and box can meet there; at a host without UDP they cannot, and find each other with a STUN server's help. */
    @Volatile var bridge = true
        private set
    /** It is for everybody: only what is locked passes. */
    @Volatile var open = false
        private set
    /** Which greeting this is. A relay that is greeted anew may have forgotten what was left with it. */
    @Volatile var greeted = 0
        private set
    /** The one that was greeted last: what is said above is of it. */
    @Volatile private var met: Place? = null
    /** The wait that is on, and how many were given up. */
    @Volatile private var waits: HttpURLConnection? = null
    private val left = AtomicInteger()
    private val hands = Executors.newFixedThreadPool(8)

    /** The address the phones open. */
    fun address(p: Place) = address(p.url, secret)

    /** Null when the relay is one and takes the key. */
    fun check(p: Place): String? = try {
        if (hello(p).optString("box") == idOf(secret)) null else tx("در این نشانی رله‌ی کاشی نیست", "There is no Kashi relay at this address")
    } catch (e: Refused) { if (p.key.isEmpty()) tx("این رله کلید می‌خواهد", "This relay needs a key") else tx("کلید رله درست نیست", "The relay key is not right") } catch (e: Exception) { tx("به این نشانی نرسیدم. باکس باید اینترنت داشته باشد.", "I couldn’t reach this address. The box needs internet.") }

    /** Another relay is meant from now on, or none: the wait at this one is given up (it throws), and does not go on for its 25 seconds. */
    fun leave() { left.incrementAndGet(); up = false; waits?.disconnect() }

    /** One wait for requests; throws when the relay is not reached. */
    fun wait(p: Place) {
        val turn = left.get()
        try {
            // a wait says nothing for 25 seconds
            if (!up || met != p) hello(p).let { raw = it.optBoolean("raw"); version = it.optString("version").take(60); watches = it.optBoolean("watch"); bridge = it.optBoolean("udp", true); open = it.optBoolean("open"); greeted++; met = p; up = true }
            val asks = post(p, "poll", NOTHING, 45_000) { waits = it; if (left.get() != turn) throw IOException("another one is meant") }.getJSONArray("asks")
            for (i in 0 until asks.length()) asks.getJSONObject(i).let { a -> hands.execute { runCatching { answer(p, a) } } }
        } catch (e: Exception) { up = false; throw e } finally { waits = null }
    }

    private fun hello(p: Place) = post(p, "hello", NOTHING, 10_000)

    /** [sends] go out once when it has heard nothing of this box for [after] ms; none of them: it is not to watch. How long ago it did so, since it was last asked; null: it did not. */
    fun watch(p: Place, after: Long, sends: List<Push.Send>): Long? {
        val all = JSONArray(sends.map { JSONObject().put("url", it.url).put("headers", JSONObject(it.headers)).put("body", Base64.getEncoder().encodeToString(it.body)) })
        return post(p, "watch", JSONObject().put("after", after).put("sends", all).toString().toByteArray(), 8_000).let { if (it.isNull("told")) null else it.getLong("told") }
    }

    private fun answer(p: Place, a: JSONObject) {
        val path = a.getString("path"); val body = Base64.getDecoder().decode(a.getString("body"))
        val far = mapOf("far" to "1", Api.OUTSIDE to "1"); val query = a.getJSONObject("query").let { q -> q.keys().asSequence().associateWith { q.getString(it) } } + far
        val r = Tongue.speaking(Api.asked(query["lang"])) {
            try { if (path == "/api/line") introduce(p, query["udp"], body) else if (path == "/api/sealed") api.sealed(body, far) else api.handle(a.getString("method"), path, query, a.optString("token"), body) }
            catch (e: Exception) { Api.error(500, tx("نشد", "That didn’t work")) }
        }
        val id = a.getString("id")
        val (out, about) = if (raw) r.body to mapOf("Content-Type" to r.type, "X-Ask" to id, "X-Status" to "${r.status}")
        else JSONObject().put("id", id).put("status", r.status).put("type", r.type).put("body", Base64.getEncoder().encodeToString(r.body)).toString().toByteArray() to JSON
        // a kept line the relay has closed since fails once; the next one is new
        try { post(p, "answer", out, 20_000, about) } catch (e: IOException) { post(p, "answer", out, 20_000, about) }
    }

    /** Open to whoever knows this box's address at the relay: a line is nothing yet, each request on it brings its own key. */
    private fun introduce(p: Place, udp: String?, body: ByteArray): Api.Reply {
        val o = JSONObject(String(body, Charsets.UTF_8)); val q = JSONObject().put("line", o.optString("line"))
        val port = udp?.toIntOrNull()?.takeIf { it in 1..65535 }
        // a relay without a bridge names no port, and brings how the phone looks from outside
        val seen = o.optJSONArray("at")?.takeIf { a -> udp == null && a.length() in 1..4 && (0 until a.length()).all { SEEN.matches(a.optString(it)) } }
        val at = if (!LINE.matches(o.optString("line"))) null else if (seen != null) line(q.put("at", seen)) else if (port == null) null
            else InetAddress.getAllByName(URL(p.url).host).firstOrNull { it is Inet4Address }?.hostAddress?.let { line(q.put("via", "$it:$port")) }
        return if (at == null) Api.error(409, tx("این راه آماده نیست", "This way is not ready")) else Api.json(JSONObject().put("at", JSONArray(at)))
    }

    private class Refused : IOException()

    private fun post(p: Place, what: String, body: ByteArray, timeout: Int, about: Map<String, String> = JSON, open: (HttpURLConnection) -> Unit = {}): JSONObject {
        val c = URL("${p.url}/box/$what").openConnection() as HttpURLConnection
        open(c)
        c.connectTimeout = 10_000; c.readTimeout = timeout; c.requestMethod = "POST"; c.doOutput = true; c.instanceFollowRedirects = false
        c.setRequestProperty("Authorization", "Bearer ${p.key}"); c.setRequestProperty("X-Box", secret)
        for ((k, v) in about) c.setRequestProperty(k, v)
        c.setFixedLengthStreamingMode(body.size)
        c.outputStream.use { it.write(body) }
        if (c.responseCode == 401) throw Refused()
        if (c.responseCode != 200) throw IOException("${c.responseCode}")
        return JSONObject(String(c.inputStream.use { it.readBytes() }, Charsets.UTF_8))
    }

    companion object {
        private val LINE = Regex("kashi[0-9a-z]{27}")
        private val SEEN = Regex("(\\d{1,3}\\.){3}\\d{1,3}:\\d{1,5}")
        private val NOTHING = "{}".toByteArray()
        private val JSON = mapOf("Content-Type" to "application/json")

        fun address(url: String, secret: String) = "$url/b/${idOf(secret)}/"
        fun idOf(secret: String) = MessageDigest.getInstance("SHA-256").digest(secret.toByteArray()).joinToString("") { "%02x".format(it) }.take(32)

        /** The phones' keys travel through it: never in the clear, but on the home network itself. */
        fun allowed(url: String): Boolean = Links.allowed(url) && !url.contains('?') && !url.contains('#') &&
            (url.startsWith("https://", true) || Regex("^http://((\\d{1,3}\\.){3}\\d{1,3})(:\\d+)?$").matchEntire(url)?.let { InetAddress.getByName(it.groupValues[1]).isSiteLocalAddress } == true)
    }
}
