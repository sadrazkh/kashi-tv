package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import org.w3c.dom.Element
import org.xml.sax.InputSource
import java.io.IOException
import java.io.StringReader
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.time.Duration
import java.time.OffsetDateTime
import javax.xml.parsers.DocumentBuilderFactory

/** [at]: when it came out; [length]; both ms, 0: not known. */
data class Video(val id: String, val title: String, val by: String, val channel: String, val at: Long, val length: Long = 0, val live: Boolean = false) {
    fun toJson(): JSONObject = JSONObject().put("id", id).put("title", title).put("by", by).put("channel", channel).put("at", at).put("length", length).put("live", live)
    /** For a phone: one that no list ever told of has no title. */
    fun shown(): JSONObject = toJson().put("title", title.ifEmpty { tx("یک ویدیو", "A video") })
    companion object {
        fun of(o: JSONObject) = Video(o.optString("id"), o.optString("title"), o.optString("by"), o.optString("channel"), o.optLong("at"), o.optLong("length"), o.optBoolean("live")).takeIf { TubeTalk.isVideo(it.id) }
        fun list(a: JSONArray?): List<Video> = a?.objects().orEmpty().mapNotNull(::of)
    }
}

data class Channel(val id: String, val name: String) {
    fun toJson(): JSONObject = JSONObject().put("id", id).put("name", name)
}

/** What YouTube is asked, and what its answers say. The addresses are in Google's documentation of the YouTube Data API v3. */
object TubeTalk {
    /** What is in the way, for the phone to show as it is. [tv]: the TV itself can still look for it. [gone]: YouTube has that channel no more. */
    class Trouble(val said: Words, val tv: Boolean = false, val gone: Boolean = false) : Exception() { override val message: String get() = said.toString() }

    val NO_KEY = Words("کلید جست‌وجو هنوز گذاشته نشده", "There is no search key yet")
    val WRONG = Words("کلید جست‌وجو درست نیست. از کنسول گوگل کامل کپی‌اش کن و دوباره بگذار.", "The search key isn’t right. Copy all of it from the Google console and put it in again.")
    val OFF = Words("این کلید هنوز به یوتیوب راه ندارد. در کنسول گوگل «YouTube Data API v3» را روشن کن و چند دقیقه بعد دوباره بزن.", "This key has no access to YouTube yet. Turn on “YouTube Data API v3” in the Google console and try again in a few minutes.")
    val LIMITED = Words("این کلید برای کار دیگری محدود شده. در کنسول گوگل فقط به «YouTube Data API v3» محدودش کن.", "This key is limited to something else. In the Google console, limit it to “YouTube Data API v3” only.")
    val SPENT = Words("جست‌وجوهای امروز تمام شد. فردا دوباره می‌شود.", "Today’s searches are used up. It works again tomorrow.")
    val SOON = Words("گوگل می‌گوید کمی صبر کن. یک دقیقه‌ی دیگر دوباره بزن.", "Google says to wait a little. Try again in a minute.")
    val ODD = Words("یوتیوب جواب درستی نداد. کمی بعد دوباره بزن.", "YouTube gave no proper answer. Try again in a moment.")
    val NO_WAY = Words("تلویزیون به یوتیوب نرسید. اینترنت و فیلترشکنش را نگاه کن.", "The TV couldn’t reach YouTube. Check its internet and VPN.")
    val NO_CHANNEL = Words("این کانال پیدا نشد", "This channel was not found")
    val NO_VIDEO = Words("این ویدیو پیدا نشد", "This video was not found")
    val NO_LINK = Words("این نه لینک یوتیوب است و نه نام یک کانال با @", "This is neither a YouTube link nor a channel name with @")
    val UNREAD = Words("کانال از این لینک پیدا نشد. لینکی به شکل youtube.com/channel/… بده، یا اول کلید جست‌وجو را بگذار.", "No channel was found from this link. Give a link like youtube.com/channel/…, or put in the search key first.")

    // both go into addresses, file names and what the TV is told to open
    fun isVideo(id: String) = Regex("[A-Za-z0-9_-]{11}").matches(id)
    fun isChannel(id: String) = Regex("UC[A-Za-z0-9_-]{22}").matches(id)
    fun mayBeKey(key: String) = Regex("[A-Za-z0-9._-]{20,200}").matches(key)

    private const val API = "https://www.googleapis.com/youtube/v3/"
    private fun q(s: String) = URLEncoder.encode(s, "UTF-8")

    fun searchFor(q: String) = "${API}search?part=snippet&type=video,channel&maxResults=25&q=${q(q)}"
    fun videos(ids: List<String>) = "${API}videos?part=snippet,contentDetails&maxResults=50&id=${ids.joinToString(",")}"
    /** The cheapest call there is. */
    val tryKey = "${API}videos?part=id&id=jNQXAC9IVRw"
    fun feed(id: String) = "https://www.youtube.com/feeds/videos.xml?channel_id=$id"
    fun picture(id: String) = "https://i.ytimg.com/vi/$id/mqdefault.jpg"
    fun watch(id: String) = "https://www.youtube.com/watch?v=$id"
    fun about(id: String) = "https://www.youtube.com/oembed?format=json&url=${q(watch(id))}"

    // ---- its answers

    fun found(body: String): Pair<List<Video>, List<Channel>> {
        val videos = mutableListOf<Video>(); val channels = mutableListOf<Channel>()
        for (o in items(body)) {
            val id = o.optJSONObject("id") ?: continue; val s = o.optJSONObject("snippet") ?: continue
            // what this one call says is written for a web page
            if (id.optString("kind") == "youtube#channel") Channel(id.optString("channelId"), plain(s.optString("title"))).takeIf { isChannel(it.id) }?.let(channels::add)
            else video(id.optString("videoId"), s, ::plain)?.let(videos::add)
        }
        return videos.distinctBy { it.id } to channels.distinctBy { it.id }
    }

    /** The same ones with how long they are, and which are live now. */
    fun filled(videos: List<Video>, body: String): List<Video> {
        val more = items(body).associateBy { it.optString("id") }
        return videos.map { v ->
            val o = more[v.id] ?: return@map v
            v.copy(length = length(o.optJSONObject("contentDetails")?.optString("duration") ?: ""), live = o.optJSONObject("snippet")?.optString("liveBroadcastContent") == "live")
        }
    }

    /** The channel an answer about a name, or about a video, leads to. */
    fun channelIn(body: String): Channel? = items(body).firstOrNull()?.let { o ->
        val s = o.optJSONObject("snippet") ?: JSONObject(); val of = s.optString("channelId")
        if (of.isEmpty()) Channel(o.optString("id"), s.optString("title")) else Channel(of, s.optString("channelTitle"))
    }?.takeIf { isChannel(it.id) }

    private fun items(body: String): List<JSONObject> = JSONObject(body).optJSONArray("items")?.objects().orEmpty()

    private fun video(id: String, s: JSONObject, read: (String) -> String = { it }): Video? =
        Video(id, read(s.optString("title")), read(s.optString("channelTitle")), s.optString("channelId"), time(s.optString("publishedAt")), 0, s.optString("liveBroadcastContent") == "live").takeIf { isVideo(it.id) }

    /** A channel's own feed: its name and its newest. */
    fun feed(channel: String, body: String): Pair<Channel, List<Video>> {
        if ("<!DOCTYPE" in body || "<feed" !in body) throw IOException("not a feed")
        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(InputSource(StringReader(body)))
        fun Element.text(tag: String) = getElementsByTagName(tag).item(0)?.textContent?.trim() ?: ""
        val name = doc.documentElement.text("title"); val all = doc.getElementsByTagName("entry")
        return Channel(channel, name) to (0 until all.length).map { all.item(it) as Element }
            .map { e -> Video(e.text("yt:videoId"), e.text("title"), e.text("name").ifEmpty { name }, channel, time(e.text("published"))) }.filter { isVideo(it.id) }
    }

    /** Why Google says no. */
    fun trouble(body: String): Trouble {
        val e = runCatching { JSONObject(body).optJSONObject("error") }.getOrNull() ?: return Trouble(ODD)
        val told = listOf("errors", "details").flatMap { e.optJSONArray(it)?.objects().orEmpty() }
        val why = told.map { it.optString("reason") }.toSet()
        return when {
            "quotaExceeded" in why || "dailyLimitExceeded" in why || told.any { it.optJSONObject("metadata")?.optString("quota_limit")?.contains("PerDay") == true } -> Trouble(SPENT, true)
            "rateLimitExceeded" in why || "RATE_LIMIT_EXCEEDED" in why -> Trouble(SOON)
            "API_KEY_INVALID" in why -> Trouble(WRONG, true)
            "SERVICE_DISABLED" in why || "accessNotConfigured" in why -> Trouble(OFF, true)
            why.any { it.startsWith("API_KEY_") } -> Trouble(LIMITED, true)
            else -> Trouble(ODD)
        }
    }

    // ---- a channel by what was pasted

    /** Where to look for a channel: its [id] itself, a [video] of it, or its [page], for which the API has a question of its own, [ask]. */
    class Lead(val id: String = "", val video: String = "", val page: String = "", val ask: String = "")

    fun lead(text: String): Lead? {
        if (isChannel(text)) return Lead(id = text)
        val (host, path, query) = if (text.startsWith("@")) listOf("", text, "")
            else Regex("^(?:https?://)?(?:[a-z0-9-]+\\.)*(youtube\\.com|youtu\\.be)/([^?#]*)(?:\\?([^#]*))?.*$", RegexOption.IGNORE_CASE).find(text)?.destructured?.toList() ?: return null
        val parts = path.split('/').filter { it.isNotEmpty() }.map { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrDefault("") }
        val first = parts.firstOrNull() ?: return null; val second = parts.getOrElse(1) { "" }
        fun video(id: String) = if (isVideo(id)) Lead(video = id) else null
        fun named(name: String, page: String, ask: String) = if (Regex("[\\p{L}\\p{M}\\p{N}._·-]{1,100}").matches(name)) Lead(page = page + q(name), ask = if (ask.isEmpty()) "" else "${API}channels?part=snippet&$ask=${q(name)}") else null
        return when {
            host.equals("youtu.be", true) -> video(first)
            first.startsWith("@") -> named(first.drop(1), "@", "forHandle")
            first == "channel" -> if (isChannel(second)) Lead(id = second) else null
            first == "user" -> named(second, "user/", "forUsername")
            first == "c" -> named(second, "c/", "")
            first == "watch" -> video(query.split('&').firstOrNull { it.startsWith("v=") }?.drop(2) ?: "")
            first in listOf("shorts", "live", "embed") -> video(second)
            else -> null
        }
    }

    /** The page's own link to its feed. */
    fun channelOf(page: String): String? = Regex("<link rel=\"alternate\" type=\"application/rss\\+xml\"[^>]*channel_id=(UC[A-Za-z0-9_-]{22})\"").find(page)?.groupValues?.get(1)

    /** On to another page of YouTube's; null: it leads elsewhere, or asks for a consent that is not ours to give. */
    fun onward(at: String, to: String): String? = runCatching { URL(URL(at), to) }.getOrNull()
        ?.takeIf { it.protocol == "https" && (it.host == "youtube.com" || it.host.endsWith(".youtube.com")) && it.host != "consent.youtube.com" }?.toString()

    // ---- small things

    fun time(s: String): Long = runCatching { OffsetDateTime.parse(s).toInstant().toEpochMilli() }.getOrDefault(0)
    fun length(s: String): Long = runCatching { Duration.parse(s).toMillis() }.getOrDefault(0)

    private val NAMED = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'")
    fun plain(s: String): String = Regex("&(?:#(\\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-z]+));").replace(s) { m ->
        val (n, x, name) = m.destructured
        val code = n.toIntOrNull() ?: x.toIntOrNull(16)
        if (code != null) (if (Character.isValidCodePoint(code)) String(Character.toChars(code)) else m.value) else NAMED[name] ?: m.value
    }
}
