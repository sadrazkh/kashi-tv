package ir.kashi.tv

import ir.kashi.tv.TubeTalk.Trouble
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlin.math.abs

/**
 * What the phones see of YouTube: the family's channels, what is new on them, what was watched, and a search. What the
 * channels last said stays in [file], so the page is there at once, and offline too. [kept] holds what must not be lost.
 * Nobody is asked for a key of Google's: it is too much to ask, and Google allows none inside of an open project. Where
 * one was given to an earlier Kashi it is used on; everywhere else the TV itself shows what a search finds.
 */
class TubeBox(private val file: File, private val pictures: File, private val kept: Kept, private val web: Web, private val open: (String) -> String?, private val now: () -> Long = System::currentTimeMillis) : YouTube {
    interface Kept { fun get(name: String): String?; fun put(name: String, value: String?) }

    /** One request, over by [end] (System.nanoTime) or an IOException. [key] is Google's, and goes nowhere else. */
    fun interface Web { fun get(url: String, key: String?, end: Long): Page }
    class Page(val code: Int, val body: ByteArray, val to: String? = null) { val text get() = String(body, Charsets.UTF_8) }

    private class Feed(val at: Long, val videos: List<Video>)
    private class Found(val at: Long, val videos: List<Video>, val channels: List<Channel>)
    private class Last<V>(private val most: Int) : LinkedHashMap<String, V>(16, .75f, true) { override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, V>) = size > most }

    private val channels by lazy { list("channels").map { Channel(it.optString("id"), it.optString("name")) }.toMutableList() }
    private val seen by lazy { list("seen").mapNotNull(Video::of).toMutableList() }
    private val later by lazy { list("later").mapNotNull(Video::of).toMutableList() }
    private val feeds = HashMap<String, Feed>()
    /** What a phone was told of and may ask for next: a title comes from here, never from the phone. */
    private val known = Last<Video>(KNOWN)
    private val found = Last<Found>(100)
    private var busy = false
    private var failed = false
    private var tried = 0L
    private var loaded = false

    /** Not where this is made: that is while the TV's home comes up. */
    private fun load() {
        if (loaded) return
        loaded = true
        runCatching {
            val o = JSONObject(file.readText()); val all = o.getJSONObject("feeds")
            for (id in all.keys()) all.getJSONObject(id).let { feeds[id] = Feed(it.optLong("at"), Video.list(it.optJSONArray("videos"))) }
            Video.list(o.optJSONArray("known")).forEach { known[it.id] = it }
        }
    }

    private fun list(name: String): List<JSONObject> = runCatching { JSONArray(kept.get(name) ?: "[]").objects() }.getOrDefault(emptyList())
    private fun key(): String? = kept.get("key")
    private fun own(id: String): Channel? = channels.find { it.id == id }
    private fun late(f: Feed?) = f == null || abs(now() - f.at) > FRESH

    // ---- the page

    @Synchronized override fun all(): JSONObject {
        load()
        renew()
        return JSONObject().put("key", key() != null).put("channels", JSONArray(channels.map { it.toJson() })).put("fresh", JSONArray(fresh().map { it.toJson() }))
            .put("seen", JSONArray(seen.map { it.shown() })).put("kept", JSONArray(later.map { it.shown() })).put("busy", busy).put("failed", failed)
    }

    private fun fresh() = channels.flatMap { feeds[it.id]?.videos.orEmpty() }.distinctBy { it.id }.sortedByDescending { it.at }.take(40)

    private fun renew() {
        val due = channels.map { it.id }.filter { late(feeds[it]) }
        if (busy || due.isEmpty() || abs(now() - tried) < AGAIN) return
        busy = true; tried = now()
        thread(name = "youtube") { try { round(due) } finally { synchronized(this) { busy = false } } }
    }

    private fun round(due: List<String>) {
        val came = AtomicInteger(); val lost = AtomicInteger(); val few = Executors.newFixedThreadPool(FEW)
        for (id in due) few.execute {
            // where the first few did not get through, the others would not either, and the phone waits
            if (came.get() > 0 || lost.get() < FEW) try { keep(feed(id, before(15))); came.incrementAndGet() }
                catch (e: Exception) { if ((e as? Trouble)?.gone == true) { gone(id); came.incrementAndGet() } else lost.incrementAndGet() }
        }
        few.shutdown()
        if (!few.awaitTermination(90, TimeUnit.SECONDS)) few.shutdownNow()
        val first = synchronized(this) { failed = came.get() == 0; fresh() }
        val full = filled(first, before(15)).associateBy { it.id }
        synchronized(this) {
            for ((id, f) in feeds.toMap()) feeds[id] = Feed(f.at, f.videos.map { full[it.id] ?: it })
            write()
        }
    }

    /** YouTube has it no more: what it had stays, and it is asked for again as the others are. */
    @Synchronized private fun gone(id: String) { if (own(id) != null) feeds[id] = Feed(now(), feeds[id]?.videos.orEmpty()) }

    @Synchronized private fun keep(read: Pair<Channel, List<Video>>, at: Long = now()) {
        val (c, videos) = read; val i = channels.indexOfFirst { it.id == c.id }
        if (i < 0) return                                                       // taken away meanwhile
        if (c.name.isNotEmpty() && c != channels[i]) { channels[i] = c; keepChannels() }
        val long = feeds[c.id]?.videos.orEmpty().associate { it.id to it.length }
        feeds[c.id] = Feed(at, videos.map { if (it.length == 0L) it.copy(length = long[it.id] ?: 0) else it })
    }

    private fun write() {
        val o = JSONObject().put("known", JSONArray(known.values.map { it.toJson() }))
            .put("feeds", JSONObject().also { all -> feeds.forEach { (id, f) -> all.put(id, JSONObject().put("at", f.at).put("videos", JSONArray(f.videos.map { it.toJson() }))) } })
        runCatching { val next = File(file.path + ".new"); next.writeText(o.toString()); next.renameTo(file) }
    }

    private fun keepChannels() = kept.put("channels", JSONArray(channels.map { it.toJson() }).toString())

    // ---- asking YouTube

    private fun feed(id: String, end: Long): Pair<Channel, List<Video>> {
        val p = web.get(TubeTalk.feed(id), null, end)
        if (p.code == 404) throw Trouble(TubeTalk.NO_CHANNEL, gone = true)
        if (p.code != 200) throw Trouble(TubeTalk.ODD)
        return TubeTalk.feed(id, p.text)
    }

    private fun api(url: String, key: String, end: Long): String = web.get(url, key, end).let { if (it.code == 200) it.text else throw TubeTalk.trouble(it.text) }

    /** With their lengths, where there is a key for it; as they are when that does not go. */
    private fun filled(videos: List<Video>, end: Long): List<Video> {
        val key = key() ?: return videos
        if (videos.isEmpty()) return videos
        return try { TubeTalk.filled(videos, api(TubeTalk.videos(videos.map { it.id }), key, end)) } catch (e: Exception) { videos }
    }

    override fun search(q: String): JSONObject = answer(24) { end ->
        val words = q.lowercase().split(Regex("\\s+")).joinToString(" ")
        val old = synchronized(this) { found[words]?.takeIf { abs(now() - it.at) < DAY } }
        val f = old ?: run {
            val none = Trouble(TubeTalk.ON_TV, true)
            // what is wrong with a key is nothing for whoever only looks for a song
            val said = try { api(TubeTalk.searchFor(q), key() ?: throw none, end) } catch (e: Trouble) { throw if (e.tv && e.said != TubeTalk.SPENT) none else e }
            val (videos, channels) = TubeTalk.found(said)
            Found(now(), filled(videos, end), channels)
        }
        synchronized(this) {
            if (f !== old) { found[words] = f; tell(f.videos) }
            JSONObject().put("videos", JSONArray(f.videos.map { it.toJson() })).put("channels", JSONArray(f.channels.map { it.toJson().put("mine", own(it.id) != null) }))
        }
    }

    override fun channel(id: String): JSONObject = answer(19) { end ->
        if (!TubeTalk.isChannel(id)) throw Trouble(TubeTalk.NO_CHANNEL)
        val old = synchronized(this) { load(); own(id)?.let { c -> feeds[id]?.let { c to it } } }
        val read = if (old != null && !late(old.second)) null else try { feed(id, end) } catch (e: Exception) { if (old == null) throw e; null }
        val (c, videos) = read ?: (old!!.first to old.second.videos)
        val full = if (videos.all { it.length > 0 }) videos else filled(videos, end)
        synchronized(this) {
            if (read != null || full !== videos) { keep(c to full, if (read != null) now() else old!!.second.at); tell(full) }
            JSONObject().put("id", id).put("name", c.name).put("mine", own(id) != null).put("videos", JSONArray(full.sortedByDescending { it.at }.take(15).map { it.toJson() }))
        }
    }

    private fun tell(videos: List<Video>) { load(); videos.forEach { known[it.id] = it }; write() }

    private val lines = Semaphore(4)

    override fun picture(id: String): ByteArray? {
        if (!TubeTalk.isVideo(id)) return null
        val f = File(pictures, "$id.jpg")
        if (f.exists()) { f.setLastModified(now()); return f.readBytes().takeIf { it.isNotEmpty() } }
        if (!lines.tryAcquire(6, TimeUnit.SECONDS)) return null
        return try {
            val p = within(9) { web.get(TubeTalk.picture(id), null, it) }
            val jpeg = if (p.code == 200 && p.body.size > 2 && p.body[0] == 0xFF.toByte() && p.body[1] == 0xD8.toByte()) p.body else ByteArray(0)
            if (jpeg.isNotEmpty() || p.code == 404) {                           // an empty one: there is none, and no need to ask again
                pictures.mkdirs()
                val part = File.createTempFile("new", "", pictures); part.writeBytes(jpeg); part.renameTo(f)
                pictures.listFiles()?.takeIf { it.size > PICTURES }?.map { it to it.lastModified() }?.sortedBy { it.second }?.take(PICTURES / 4)?.forEach { it.first.delete() }
            }
            jpeg.takeIf { it.isNotEmpty() }
        } catch (e: Exception) { null } finally { lines.release() }
    }

    // ---- what the phones change

    override fun play(id: String): String? {
        if (!TubeTalk.isVideo(id)) return TubeTalk.NO_VIDEO.toString()
        open(TubeTalk.watch(id))?.let { return it }
        val told = synchronized(this) {
            load()
            val v = about(id) ?: Video(id, "", "", "", 0)
            seen.removeAll { it.id == id }; seen.add(0, v.copy(live = false))
            while (seen.size > SEEN) seen.removeAt(SEEN)
            keepSeen(); v.title.isNotEmpty()
        }
        if (!told) thread(name = "youtube") { named(id) }
        return null
    }

    @Synchronized override fun seen(title: String): String? { load(); return seen.firstOrNull { it.title.isNotEmpty() && it.title.trim().equals(title.trim(), ignoreCase = true) }?.id }

    private fun keepSeen() = kept.put("seen", JSONArray(seen.map { it.toJson() }).toString())

    /** One that came as a link, and that no list told of: what YouTube tells of it to everybody. */
    private fun named(id: String) {
        val o = runCatching { web.get(TubeTalk.about(id), null, before(15)).takeIf { it.code == 200 }?.let { JSONObject(it.text) } }.getOrNull() ?: return
        synchronized(this) {
            val i = seen.indexOfFirst { it.id == id && it.title.isEmpty() }
            if (i >= 0) { seen[i] = seen[i].copy(title = o.optString("title"), by = o.optString("author_name")); keepSeen() }
        }
    }

    private fun about(id: String): Video? = known[id] ?: feeds.values.firstNotNullOfOrNull { f -> f.videos.find { it.id == id } } ?: (seen + later).find { it.id == id }

    @Synchronized override fun keep(id: String, on: Boolean): String? {
        load()
        val v = about(id)
        if (on && v == null) return TubeTalk.NO_VIDEO.toString()
        if (on && later.none { it.id == id } && later.size >= LATER) return tx("بیشتر از $LATER ویدیو نمی‌شود. اول ستاره‌ی یکی را بردار.", "No more than $LATER videos. Take the star off one first.")
        if (!later.removeAll { it.id == id } && !on) return null
        if (on) later.add(0, v!!.copy(live = false))
        kept.put("later", JSONArray(later.map { it.toJson() }).toString())
        return null
    }

    @Synchronized override fun mine(id: String, name: String, on: Boolean): JSONObject {
        if (!TubeTalk.isChannel(id)) return JSONObject().put("error", TubeTalk.NO_CHANNEL.toString())
        load()
        if (on) return add(Channel(id, name), null)
        val c = own(id) ?: Channel(id, name)
        channels.remove(c); feeds.remove(id); keepChannels(); write()
        return c.toJson()
    }

    override fun mine(url: String): JSONObject = answer(23) { end ->
        val c = whose(TubeTalk.lead(url) ?: throw Trouble(TubeTalk.NO_LINK), end)
        val read = try { feed(c.id, end) } catch (e: Exception) { if (c.name.isEmpty()) throw e; null }
        synchronized(this) { load(); add(read?.first ?: c, read?.second) }
    }

    private fun add(c: Channel, videos: List<Video>?): JSONObject {
        own(c.id)?.let { return it.toJson() }
        if (channels.size >= MOST) return JSONObject().put("error", tx("بیشتر از $MOST کانال نمی‌شود. اول یکی را بردار.", "No more than $MOST channels. Remove one first."))
        channels.add(c); keepChannels()
        if (videos != null) { keep(c to videos); write() }
        tried = 0                                                               // what is new on it is asked for with the next look
        return c.toJson()
    }

    private fun whose(lead: TubeTalk.Lead, end: Long): Channel {
        if (lead.id.isNotEmpty()) return Channel(lead.id, "")
        val ask = if (lead.video.isNotEmpty()) TubeTalk.videos(listOf(lead.video)) else lead.ask
        val key = key()
        if (key != null && ask.isNotEmpty()) try { TubeTalk.channelIn(api(ask, key, end))?.let { return it } } catch (e: Trouble) { }
        if (lead.video.isEmpty()) return Channel(idOn(lead.page, end), "")
        val p = web.get(TubeTalk.about(lead.video), null, end)
        if (p.code != 200) throw Trouble(TubeTalk.NO_VIDEO)
        val by = TubeTalk.lead(JSONObject(p.text).optString("author_url")) ?: throw Trouble(TubeTalk.UNREAD)
        return Channel(by.id.ifEmpty { idOn(by.page, end) }, "")
    }

    private fun idOn(page: String, end: Long): String {
        var at = "https://www.youtube.com/$page"
        repeat(5) {
            val p = web.get(at, null, end)
            if (p.code == 404) throw Trouble(TubeTalk.NO_CHANNEL)
            if (p.to == null) return TubeTalk.channelOf(p.text) ?: throw Trouble(TubeTalk.UNREAD)
            at = TubeTalk.onward(at, p.to) ?: throw Trouble(TubeTalk.UNREAD)
        }
        throw Trouble(TubeTalk.UNREAD)
    }

    override fun key(key: String): String? {
        if (key.isEmpty()) { kept.put("key", null); synchronized(this) { found.clear() }; return null }
        if (!TubeTalk.mayBeKey(key)) return TubeTalk.WRONG.toString()
        answer(20) { end -> api(TubeTalk.tryKey, key, end); JSONObject() }.optString("error").let { if (it.isNotEmpty()) return it }
        kept.put("key", key)
        synchronized(this) { load(); for ((id, f) in feeds.toMap()) feeds[id] = Feed(0, f.videos); tried = 0 }          // their lengths can be had now
        return null
    }

    // ---- in time

    private fun answer(seconds: Long, work: (Long) -> JSONObject): JSONObject = try { within(seconds, work) }
        catch (e: Trouble) { JSONObject().put("error", e.message).apply { if (e.tv) put("tv", true) } }
        catch (e: IOException) { JSONObject().put("error", TubeTalk.NO_WAY.toString()) }
        catch (e: Exception) { JSONObject().put("error", TubeTalk.ODD.toString()) }

    /** A name that is looked up knows no timeout: the phone gets its answer all the same. */
    private fun <T> within(seconds: Long, work: (Long) -> T): T {
        val end = before(seconds - 2)
        val asker = Tongue.now                                                  // it is answered in its own language from there too
        val task = FutureTask(Callable { Tongue.speaking(asker) { work(end) } })
        thread(name = "youtube") { task.run() }
        return try { task.get(seconds, TimeUnit.SECONDS) }
            catch (e: ExecutionException) { throw e.cause ?: e }
            catch (e: TimeoutException) { task.cancel(true); throw IOException("no answer") }
    }

    private fun before(seconds: Long) = System.nanoTime() + seconds * 1_000_000_000

    private companion object {
        const val FRESH = 15 * 60_000L
        const val AGAIN = 10_000L
        const val DAY = 24 * 3_600_000L
        const val FEW = 4
        const val MOST = 30
        const val SEEN = 20
        const val LATER = 100
        const val KNOWN = 300
        const val PICTURES = 800
    }
}
