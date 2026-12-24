package ir.kashi.tv

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.Executors

/**
 * The box's end of the relay (relay/server.js), for a phone in another city. Nobody can reach into the
 * home, so the box asks the relay for the phones' requests and answers each one. The requests are those
 * of the home network, checked by the same Api — but for pairing, which needs the TV before one's eyes.
 */
class Away(private val api: Api, private val secret: String) {
    data class Place(val url: String, val key: String)

    /** Whether the last word with the relay went well. */
    @Volatile var up = false
    private val hands = Executors.newFixedThreadPool(8)

    /** The address the phones open. */
    fun address(p: Place) = "${p.url}/b/${idOf(secret)}/"

    /** Null when the relay is one and takes the key. */
    fun check(p: Place): String? = try {
        if (post(p, "hello", JSONObject(), 10_000).optString("box") == idOf(secret)) null else "در این نشانی رله‌ی کاشی نیست"
    } catch (e: Refused) { "کلید رله درست نیست" } catch (e: Exception) { "به این نشانی نرسیدم. باکس باید اینترنت داشته باشد." }

    /** One wait for requests; throws when the relay is not reached. */
    fun wait(p: Place) {
        try {
            if (!up) { post(p, "hello", JSONObject(), 10_000); up = true }          // a wait says nothing for 25 seconds
            val asks = post(p, "poll", JSONObject(), 45_000).getJSONArray("asks")
            for (i in 0 until asks.length()) asks.getJSONObject(i).let { a -> hands.execute { runCatching { answer(p, a) } } }
        } catch (e: Exception) { up = false; throw e }
    }

    private fun answer(p: Place, a: JSONObject) {
        val path = a.getString("path")
        val query = a.getJSONObject("query").let { q -> q.keys().asSequence().associateWith { q.getString(it) } } + ("far" to "1")
        val r = if (path == "/api/pair") Api.error(403, "وصل کردن گوشی تازه فقط در خانه و با وای‌فای باکس انجام می‌شود")
        else try { api.handle(a.getString("method"), path, query, a.optString("token"), Base64.getDecoder().decode(a.getString("body"))) }
        catch (e: Exception) { Api.error(500, "نشد") }
        val out = JSONObject().put("id", a.getString("id")).put("status", r.status).put("type", r.type).put("body", Base64.getEncoder().encodeToString(r.body))
        // a kept line the relay has closed since fails once; the next one is new
        try { post(p, "answer", out, 20_000) } catch (e: IOException) { post(p, "answer", out, 20_000) }
    }

    private class Refused : IOException()

    private fun post(p: Place, what: String, body: JSONObject, timeout: Int): JSONObject {
        val c = URL("${p.url}/box/$what").openConnection() as HttpURLConnection
        c.connectTimeout = 10_000; c.readTimeout = timeout; c.requestMethod = "POST"; c.doOutput = true; c.instanceFollowRedirects = false
        c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("Authorization", "Bearer ${p.key}"); c.setRequestProperty("X-Box", secret)
        val bytes = body.toString().toByteArray()
        c.setFixedLengthStreamingMode(bytes.size)
        c.outputStream.use { it.write(bytes) }
        if (c.responseCode == 401) throw Refused()
        if (c.responseCode != 200) throw IOException("${c.responseCode}")
        return JSONObject(String(c.inputStream.use { it.readBytes() }, Charsets.UTF_8))
    }

    companion object {
        fun idOf(secret: String) = MessageDigest.getInstance("SHA-256").digest(secret.toByteArray()).joinToString("") { "%02x".format(it) }.take(32)

        /** The phones' keys travel through it: never in the clear, but on the home network itself. */
        fun allowed(url: String): Boolean = Links.allowed(url) && !url.contains('?') && !url.contains('#') &&
            (url.startsWith("https://", true) || Regex("^http://((\\d{1,3}\\.){3}\\d{1,3})(:\\d+)?$").matchEntire(url)?.let { InetAddress.getByName(it.groupValues[1]).isSiteLocalAddress } == true)
    }
}
