package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * The user's own archive (docs/archive.md): what it has, as it was read the last time, and how far each of it was watched. Its films
 * stay where they are. The address may have a key in it: it is kept here, and told to nobody and no log.
 * [file]: what was read, so that it is there after a power cut too. [small]: makes a poster small, into a JPEG. [ticks]: ms that only
 * ever go on, whatever the clock says. [here]: how it is with a part that is kept on the box, for the phones.
 */
class Archive(private val file: File, private val pictures: File, private val kept: Kept, private val web: Web, private val now: () -> Long = System::currentTimeMillis,
              private val ticks: () -> Long = { System.nanoTime() / 1_000_000 }, private val here: (part: String) -> JSONObject? = { null }, private val small: (from: File, to: File) -> Boolean) {
    interface Kept { fun get(name: String): String?; fun put(name: String, value: String?) }
    /** Reads what is at an address, up to [most] bytes and until [end] (System.nanoTime). What is in the way is thrown as a [Catalogue.Trouble]. */
    fun interface Web { fun get(url: String, most: Int, end: Long): Got }
    class Got(val from: URL, val body: ByteArray)

    /** How far one part was watched, and [on] when that was. */
    private class Mark(val at: Long, val length: Long, val seen: Boolean, val on: Long)

    /** [said]: why it was not read the last time. */
    class Shown(val all: Catalogue?, val host: String, val read: Long, val said: Words?)
    /** Null: it has no address. */
    val shown = MutableStateFlow<Shown?>(null)
    /** Another number: something is another, or was watched. */
    val changed = MutableStateFlow(0)

    private val marks = LinkedHashMap<String, Mark>()
    private var loaded = false
    private var tried: Long? = null
    private var rest = 0L

    /** It has an address, read or not yet. */
    val set: Boolean get() = address != null
    private val address: String? get() = kept.get(URL_KEY)?.ifEmpty { null }
    private fun hostOf(url: String) = runCatching { URL(url).host }.getOrDefault("")

    /** What was kept; the first time that takes a moment. Not for the main thread. */
    @Synchronized fun load() {
        if (loaded) return
        runCatching { JSONArray(kept.get(SEEN_KEY) ?: "[]") }.getOrNull()?.let { a ->
            for (i in 0 until a.length()) a.optJSONArray(i)?.let { m -> marks[m.optString(0)] = Mark(m.optLong(1), m.optLong(2), m.optInt(3) == 1, m.optLong(4)) }
        }
        val url = address
        if (url != null) {
            // one that is of another address, or cut off by the power, is none
            val was = runCatching { JSONObject(file.readText()) }.getOrNull()?.takeIf { it.optString("url") == url }
            val all = was?.let { runCatching { Catalogue.read(it.getString("text"), URL(it.getString("from"))) }.getOrNull() }
            shown.value = Shown(all, hostOf(url), if (all != null) was.optLong("at") else 0, null)
        }
        loaded = true
        changed.value++
    }

    // ---- reading it

    private val reading = Any()

    /** Another address, read at once; an empty one takes the archive away. {name, items, skipped} or {error}. Up to 25 seconds. */
    fun address(url: String): JSONObject {
        load()
        if (url.isEmpty()) {
            synchronized(this) { kept.put(URL_KEY, null); shown.value = null; changed.value++ }
            file.delete(); pictures.deleteRecursively()
            return JSONObject().put("name", "").put("items", 0).put("skipped", 0)
        }
        return read(url)
    }

    /** The same one again. */
    fun look(): JSONObject { load(); return address?.let(::read) ?: JSONObject().put("error", tx("آرشیو هنوز نشانی ندارد", "The archive has no address yet")) }

    private fun read(url: String): JSONObject = synchronized(reading) {
        val same = url == address
        synchronized(this) { tried = ticks() }
        val (from, text, all) = try {
            val got = web.get(url, MOST, System.nanoTime() + PATIENCE); val text = String(got.body, Charsets.UTF_8)
            Triple(got.from, text, Catalogue.read(text, got.from))
        } catch (e: Exception) {
            val why = (e as? Catalogue.Trouble)?.why ?: FAR
            // it is an old one that stays, and the next try is not a long way off
            if (same) synchronized(this) { rest = if (shown.value?.all == null) 60_000L else SOON; shown.value = shown.value?.let { Shown(it.all, it.host, it.read, why) }; changed.value++ }
            return JSONObject().put("error", why.toString())
        }
        val part = File(file.path + ".new")
        runCatching { part.writeText(JSONObject().put("url", url).put("from", from.toString()).put("at", now()).put("text", text).toString()); if (!part.renameTo(file)) throw IOException() }
        synchronized(this) {
            if (same && address != url) return JSONObject().put("error", tx("آرشیو هنوز نشانی ندارد", "The archive has no address yet"))    // taken away meanwhile
            kept.put(URL_KEY, url); rest = OFTEN
            shown.value = Shown(all, hostOf(url), now(), null); changed.value++
        }
        JSONObject().put("name", all.name).put("items", all.items.size).put("skipped", all.skipped)
    }

    private val busy = AtomicBoolean()
    /** Called now and then; [opened]: somebody is looking at it, and wants what is new. It is read beside whoever calls. */
    fun due(opened: Boolean = false) {
        if (address == null) return
        load()
        val since = synchronized(this) { tried?.let { ticks() - it } }
        if (since != null && since < (if (opened) minOf(SOON, rest) else rest)) return
        if (busy.compareAndSet(false, true)) thread(name = "archive", isDaemon = true) { try { look() } finally { busy.set(false) } }
    }

    // ---- what is watched

    private fun mark(id: String): Mark? = marks[id]
    /** The part of this name, and what it is of. */
    fun part(id: String): Pair<Catalogue.Item, Catalogue.Part>? { load(); return shown.value?.all?.part(id) }

    /** What plays under this name: a part of its own, or of a series the one whose turn it is. */
    fun plays(id: String): Pair<Catalogue.Item, Catalogue.Part>? {
        part(id)?.let { return it }
        val item = shown.value?.all?.item(id) ?: return null
        return item to (turn(item) ?: item.parts.first())
    }

    /** Where it is gone on from, in ms. */
    @Synchronized fun at(id: String): Long = mark(id)?.takeIf { !it.seen }?.at ?: 0

    /** (at, length, seen); null: nobody has begun it. */
    @Synchronized fun far(id: String): Triple<Long, Long, Boolean>? = mark(id)?.let { Triple(it.at, it.length, it.seen) }

    @Synchronized fun reached(id: String, at: Long, length: Long, on: Boolean) {
        val was = marks.remove(id); val ended = Films.ended(at, length)
        // looked into again it was seen all the same
        marks[id] = Mark(if (ended) 0 else at, length, ended || was?.seen == true && at < LITTLE, now())
        while (marks.size > MARKS) marks.remove(marks.keys.first())
        kept.put(SEEN_KEY, JSONArray(marks.map { (k, m) -> JSONArray(listOf(k, m.at, m.length, if (m.seen) 1 else 0, m.on)) }).toString())
        if (!on || ended) changed.value++
    }

    /** The part of it that was on last; null: nobody has begun it. */
    private fun last(item: Catalogue.Item): Catalogue.Part? = item.parts.filter { it.id in marks }.maxByOrNull { marks.getValue(it.id).on }

    /** The part to go on with: the one that was left, else the one after it. Null: not begun, or seen to its end. */
    @Synchronized fun turn(item: Catalogue.Item): Catalogue.Part? {
        val last = last(item) ?: return null
        return if (marks.getValue(last.id).seen) item.parts.getOrNull(item.parts.indexOf(last) + 1) else last
    }

    /** The part after this one. */
    fun after(id: String): Pair<Catalogue.Item, Catalogue.Part>? = part(id)?.let { (item, p) -> item.parts.getOrNull(item.parts.indexOf(p) + 1)?.let { item to it } }

    /** «ادامه بده»: what was begun and not ended, the last one first. */
    @Synchronized fun next(): List<Pair<Catalogue.Item, Catalogue.Part>> {
        val all = shown.value?.all ?: return emptyList()
        // from what was watched, not through thousands of films
        return marks.keys.toList().asReversed().mapNotNull { all.part(it)?.first }.distinct().mapNotNull { i ->
            val last = marks.getValue(last(i)!!.id)
            val begun = i.parts.any { p -> marks[p.id]?.let { it.seen || it.at >= LITTLE } == true }
            if (!begun || now() - last.on > FORGOTTEN) null else turn(i)?.let { i to it }
        }.take(NEXT)
    }

    @Synchronized fun seen(item: Catalogue.Item): Boolean = item.parts.all { marks[it.id]?.seen == true }

    // ---- for the phones

    fun brief(): JSONObject? { load(); return shown.value?.let { JSONObject().put("n", changed.value).put("name", nameOf(it)).put("items", it.all?.items?.size ?: 0) } }
    private fun nameOf(s: Shown) = s.all?.name.orEmpty()

    private fun JSONObject.seenOf(id: String) = far(id)?.let { (at, length, seen) -> put("at", at).put("length", length).put("seen", seen) } ?: put("at", 0).put("length", 0).put("seen", false)
    /** [keeps]: it can be kept on the box. */
    private fun JSONObject.hereOf(p: Catalogue.Part) = put("keeps", p.type != Catalogue.HLS).put("kept", here(p.id) ?: JSONObject.NULL)
    private fun json(i: Catalogue.Item): JSONObject = JSONObject().put("id", i.id).put("title", i.title).put("year", i.year).put("kind", if (i.film != null) "film" else "series").put("group", i.group)
        .put("poster", i.poster.isNotEmpty()).put("episodes", if (i.film != null) 0 else i.parts.size).let { o -> if (i.film != null) o.seenOf(i.film.id) else o.put("at", 0).put("length", 0).put("seen", seen(i)) }

    fun json(from: Int, q: String, group: String): JSONObject {
        load()
        val s = shown.value ?: return JSONObject().put("set", false).put("name", "").put("host", "").put("at", 0).put("said", "").put("skipped", 0).put("groups", JSONArray()).put("next", JSONArray()).put("total", 0).put("items", JSONArray())
        val found = s.all?.find(q, group).orEmpty()
        return JSONObject().put("set", true).put("name", nameOf(s)).put("host", s.host).put("at", s.read).put("said", s.said?.toString() ?: "").put("skipped", s.all?.skipped ?: 0)
            .put("groups", JSONArray(s.all?.groups.orEmpty())).put("total", found.size).put("items", JSONArray(found.drop(maxOf(0, from)).take(PAGE).map(::json)))
            .put("next", JSONArray(if (from > 0 || q.isNotEmpty() || group.isNotEmpty()) emptyList() else next().map { (i, p) ->
                JSONObject().put("id", p.id).put("item", i.id).put("title", i.title).put("part", if (i.film != null) "" else partOf(i, p)).put("poster", i.poster.isNotEmpty()).seenOf(p.id)
            }))
    }

    /** «فصل ۲، قسمت ۳»; the season only where there are more. */
    fun partOf(i: Catalogue.Item, p: Catalogue.Part): String = listOfNotNull(i.seasons.takeIf { it.size > 1 }?.first { p in it.parts }?.name, p.title).joinToString(tx("، ", ", "))

    fun json(id: String): JSONObject? {
        load()
        val i = shown.value?.all?.item(id) ?: return null
        return json(i).put("about", i.about).put("next", turn(i)?.id ?: "").also { o -> i.film?.let { o.hereOf(it) } }
            .put("seasons", JSONArray(i.seasons.map { s -> JSONObject().put("name", s.name).put("parts", JSONArray(s.parts.map { p -> JSONObject().put("id", p.id).put("title", p.title).seenOf(p.id).hereOf(p) })) }))
    }

    // ---- posters and subtitles

    private val lines = Semaphore(4)

    /** Its poster, small, fetched once. Null: it has none, or none came. Not for the main thread. */
    fun poster(id: String): File? {
        val url = shown.value?.all?.item(id)?.poster?.ifEmpty { null } ?: return null
        val f = File(pictures, Pairing.sha256(url).take(32) + ".jpg")
        if (f.exists() && (f.length() > 0 || now() - f.lastModified() in 0..DAY)) { if (f.length() > 0) f.setLastModified(now()); return f.takeIf { it.length() > 0 } }
        if (!lines.tryAcquire(12, TimeUnit.SECONDS)) return null
        try {
            if (f.exists() && f.length() > 0) return f                          // another one brought it meanwhile
            pictures.mkdirs()
            val got = try { web.get(url, POSTER, System.nanoTime() + 12_000_000_000L) } catch (e: Catalogue.Trouble) { f.writeBytes(ByteArray(0)); f.setLastModified(now()); return null }     // it says no: not asked again today
            val raw = File.createTempFile("raw", "", pictures); val part = File.createTempFile("new", "", pictures)
            try { raw.writeBytes(got.body); if (!small(raw, part)) part.writeBytes(ByteArray(0)); part.setLastModified(now()); part.renameTo(f) } finally { raw.delete(); part.delete() }
            pictures.listFiles()?.takeIf { it.size > POSTERS }?.map { it to it.lastModified() }?.sortedBy { it.second }?.take(POSTERS / 4)?.forEach { it.first.delete() }
            return f.takeIf { it.length() > 0 }
        } catch (e: Exception) { return null } finally { lines.release() }
    }

    /** The subtitles of one part, in [dir], each under the name it is to be offered by. What does not come in time is left out: the film must begin. */
    fun subs(part: Catalogue.Part, dir: File): List<File> {
        dir.deleteRecursively()
        if (part.subs.isEmpty()) return emptyList()
        dir.mkdirs()
        val end = System.nanoTime() + 8_000_000_000L; val names = HashSet<String>()
        return part.subs.mapIndexedNotNull { n, s ->
            runCatching {
                val text = Names.words(web.get(s.url, SUBTITLE, end).body)
                val ending = when { text.trimStart('\uFEFF').startsWith("WEBVTT") -> "vtt"; "[Script Info]" in text.take(2_000) -> "ass"; "-->" in text -> "srt"; else -> return@runCatching null }
                var name = Names.safe(s.name, "").ifEmpty { tx("زیرنویس", "Subtitles") }
                if (!names.add(name)) name += " " + Names.digits(n + 1)
                File(dir, "$name.$ending").apply { writeText(text) }
            }.getOrNull()
        }
    }

    companion object {
        /** The place of this name on the films' screen, and what the tile on the TV's home leads to. */
        const val PLACE = "archive"
        const val URL_KEY = "url"
        const val SEEN_KEY = "seen"
        const val PAGE = 60
        const val NEXT = 12
        private const val MOST = 4 shl 20
        private const val POSTER = 8 shl 20
        private const val SUBTITLE = 5_000_000
        private const val PATIENCE = 22_000_000_000L
        private const val OFTEN = 3 * 3_600_000L
        private const val SOON = 10 * 60_000L
        private const val DAY = 86_400_000L
        private const val FORGOTTEN = 90 * DAY
        /** Who looked into one for less has not begun it. */
        const val LITTLE = 60_000L
        private const val MARKS = 2_000
        private const val POSTERS = 1_500

        fun has(id: String) = id.startsWith(Catalogue.MARK)

        val FAR = Words("به آرشیو نرسیدم. نشانی یا اینترنت باکس را نگاه کن.", "I couldn’t reach the archive. Check the address or the box’s internet.")
        val LARGE = Words("این فایل بزرگ‌تر از آن است که کاشی بخواند.", "This file is larger than Kashi can read.")
        fun refusal(code: Int): Words = Names.both { when (code) {
            401, 403 -> tx("آرشیو این را نمی‌دهد (${Names.digits(code)}). کلید داخل نشانی را نگاه کن.", "The archive won’t give this (${Names.digits(code)}). Check the key in the address.")
            404, 410 -> tx("در این نشانی چیزی نیست (${Names.digits(code)}).", "There is nothing at this address (${Names.digits(code)}).")
            else -> tx("سایت آرشیو جواب درستی نداد (${Names.digits(code)}).", "The archive’s site gave no proper answer (${Names.digits(code)}).")
        } }
    }
}

/** Straight to the archive's site, as the player goes to its films: a list that comes another way than they do would promise what does not play. */
object ArchiveWeb : Archive.Web {
    override fun get(url: String, most: Int, end: Long): Archive.Got {
        fun left() = ((end - System.nanoTime()) / 1_000_000).toInt().also { if (it <= 0) throw SocketTimeoutException() }
        var at = URL(url)
        repeat(6) {
            val c = at.openConnection() as HttpURLConnection
            try {
                // followed here: HttpURLConnection does not go from http to https, and would go anywhere else
                c.instanceFollowRedirects = false; c.connectTimeout = minOf(left(), 10_000); c.readTimeout = minOf(left(), 15_000)
                c.setRequestProperty("User-Agent", "Kashi")
                val code = c.responseCode
                if (code in listOf(301, 302, 303, 307, 308)) {
                    at = Catalogue.address(at, c.getHeaderField("Location") ?: throw IOException("no way"))?.let(::URL) ?: throw IOException("no way")
                    return@repeat
                }
                if (code in 500..599 || code == 408 || code == 429) throw Busy(code)
                if (code !in 200..299) throw Catalogue.Trouble(Archive.refusal(code))
                if (c.contentLengthLong > most) throw Catalogue.Trouble(Archive.LARGE)
                val out = ByteArrayOutputStream()
                c.inputStream.use { from ->
                    val b = ByteArray(1 shl 14)
                    while (true) { val n = from.read(b); if (n < 0) break; out.write(b, 0, n); if (out.size() > most) throw Catalogue.Trouble(Archive.LARGE); left() }
                }
                return Archive.Got(at, out.toByteArray())
            } finally { c.disconnect() }
        }
        throw IOException("round and round")
    }
    /** It may be well again in a moment: nothing to remember of it. */
    private class Busy(code: Int) : IOException("$code")
}
