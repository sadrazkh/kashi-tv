package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.security.SecureRandom
import java.util.logging.Logger

/**
 * The films that came by Kashi, from a phone or from a link, and when each goes again. Only these ever
 * go by themselves. Each has a folder of its own, by its id, in [home] of its place (null: that flash is not there now).
 * [bin]: something was thrown away there that still takes room.
 */
class Films(saved: String?, private val save: (String) -> Unit, private val clock: () -> Long, private val sane: Long,
            private val room: (File) -> Long = File::getUsableSpace, private val bin: (String) -> Boolean = { false }, private val home: (String) -> File?) {
    class Film(val id: String, val name: String, val from: String, val url: String, val place: String, val began: Long) {
        /** 0: not known yet. */
        @Volatile var size = 0L
        @Volatile var got = 0L
        @Volatile var keep = NEVER
        /** When all of it was here, and when it was watched to its end; 0: not yet. */
        @Volatile var arrived = 0L
        @Volatile var seen = 0L
        @Volatile var at = 0L
        @Volatile var length = 0L
        /** Why it did not come. */
        @Volatile var said = ""
        /** What the site calls this very file: with another one it is begun again. */
        @Volatile var tag = ""
        /** A piece of it came a moment ago (not kept). */
        @Volatile var moved = 0L

        val title get() = Names.title(name)
        val state get() = when { arrived > 0 -> READY; said.isNotEmpty() -> STOPPED; moved != 0L && System.nanoTime() - moved < 12_000_000_000 -> COMING; else -> WAITING }
        /** When it goes by itself; null: it does not, or not before it was watched. */
        val until: Long? get() = when {
            arrived == 0L -> null
            keep == SEEN -> if (seen > 0) seen + GRACE else null
            else -> DAYS[keep]?.let { arrived + it * 86_400_000L }
        }
    }

    private val all = ArrayList<Film>()
    /** Another number: the list is another. */
    val changed = MutableStateFlow(0)

    /** The list was read whole: what is in no list may be taken away. */
    private val whole: Boolean

    init {
        whole = runCatching { JSONArray(saved ?: "[]") }.getOrNull()?.let { a ->
            for (i in 0 until a.length()) a.optJSONObject(i)?.let { o ->
                all += Film(o.getString("id"), o.getString("name"), o.optString("from"), o.optString("url"), o.optString("place", BOX), o.optLong("began")).apply {
                    size = o.optLong("size"); keep = o.optString("keep", NEVER); arrived = o.optLong("arrived"); seen = o.optLong("seen")
                    at = o.optLong("at"); length = o.optLong("length"); said = o.optString("said"); tag = o.optString("tag")
                }
            }
            true
        } ?: false
        for (f in all) if (f.arrived > 0) f.got = f.size
        back(BOX)
    }

    /** That place is there, for the first time since the start or again: how much of the unfinished ones it has. */
    @Synchronized fun back(place: String) {
        for (f in all) if (f.place == place && f.arrived == 0L && f.got == 0L) file(f)?.let { f.got = sure(it) }
        changed.value++
    }

    @Synchronized private fun kept(quietly: Boolean = false) {
        save(JSONArray(all.map { f ->
            JSONObject().put("id", f.id).put("name", f.name).put("from", f.from).put("url", f.url).put("place", f.place).put("began", f.began)
                .put("size", f.size).put("keep", f.keep).put("arrived", f.arrived).put("seen", f.seen).put("at", f.at).put("length", f.length).put("said", f.said).put("tag", f.tag)
        }).toString())
        if (!quietly) changed.value++
    }

    private fun dir(f: Film): File? = home(f.place)?.let { File(it, f.id) }
    /** Null: its flash is not there. */
    fun file(f: Film): File? = dir(f)?.let { File(it, f.name) }
    @Synchronized fun find(id: String): Film? = all.firstOrNull { it.id == id }
    /** The newest first; those on a flash that is away are away with it. */
    @Synchronized fun list(): List<Film> = all.filter { home(it.place) != null }.sortedByDescending { it.began }

    /** What is really left for another one there: the ones on their way have theirs already. */
    @Synchronized fun free(place: String): Long {
        val d = home(place) ?: return 0
        return maxOf(0, room(d) - (if (place == BOX) RESERVE else 0) - all.filter { it.place == place && it.arrived == 0L && it.said.isEmpty() }.sumOf { maxOf(0, it.size - it.got) })
    }
    private fun noRoom(size: Long, place: String): String? {
        val free = free(place)
        return if (size <= free) null else noRoom(size, free, bin(place))
    }

    /** The film, or what is in the way. */
    @Synchronized fun add(name: String, size: Long, from: String, url: String, keep: String, place: String): Pair<Film?, String?> {
        val called = Names.safe(name)
        if (keep !in KEEPS) return null to "نگفتی کی پاک شود"
        val home = home(place) ?: return null to if (place == BOX) "حافظه‌ی باکس هنوز آماده نیست. کمی بعد دوباره بزن." else "این فلش دیگر وصل نیست"
        // the same again goes on where it was left
        all.firstOrNull { it.from == from && it.arrived == 0L && it.place == place && if (from == LINK) it.url == url else it.name == called && it.size == size }?.let { f ->
            f.keep = keep; go(f)
            return f to null
        }
        if (all.size >= MAX) return null to "فهرست پر است. اول چند تا را پاک کن."
        noRoom(size, place)?.let { return null to it }
        val f = Film(ByteArray(6).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }, called, from, url, place, clock())
        f.size = size; f.keep = keep
        if (!File(home, f.id).mkdirs()) return null to "روی این حافظه نمی‌شود نوشت"
        all += f; kept()
        return f to null
    }

    /**
     * The next bytes of it. Those of another place than its end are not taken: [Film.got] tells where it is.
     * Only this film is held up by the writing: a slow flash must not stop the TV's screen, which reads the list.
     */
    fun piece(f: Film, at: Long, b: ByteArray, n: Int = b.size): String? = synchronized(f) { write(f, at, b, n) }
    private fun write(f: Film, at: Long, b: ByteArray, n: Int): String? {
        f.moved = System.nanoTime()
        if (at != f.got || f.arrived > 0 || n == 0) return null
        if (f.size in 1 until at + n) return "این فایل عوض شده. دوباره از اول بفرست."
        val file = file(f) ?: return "فلش جدا شد"
        try {
            if (at == 0L) file.parentFile?.mkdirs()             // somebody may have taken its folder away
            RandomAccessFile(file, "rw").use { it.seek(at); it.write(b, 0, n) }
        } catch (e: IOException) {
            val m = e.message.orEmpty()
            Logger.getLogger("Films").warning("${f.id} at $at: $m")
            return when {
                "EFBIG" in m || "too large" in m -> TOO_LARGE
                "ENOSPC" in m || "No space" in m -> full(bin(f.place))
                else -> "روی این حافظه نوشته نشد"
            }
        }
        f.got += n
        if (f.got == f.size) arrive(f)
        return null
    }

    fun arrive(f: Film) {
        runCatching { file(f)?.let { RandomAccessFile(it, "rw").use { r -> r.fd.sync() } } }       // the power may go the next moment
        synchronized(this) { f.size = f.got; f.said = ""; f.arrived = maxOf(clock(), 1); kept() }
    }

    /** The site told more about it: how long it is, and that it is still the same one. */
    @Synchronized fun told(f: Film, size: Long, tag: String): String? {
        if (f.got > 0 && f.tag != tag || size in 1 until f.got) again(f)
        val new = f.size != size
        f.size = 0
        noRoom(size - f.got, f.place)?.let { f.size = size; return it }
        f.size = size; f.tag = tag
        if (new) kept()
        return null
    }

    /** From its first byte. */
    @Synchronized fun again(f: Film) { file(f)?.delete(); f.got = 0 }

    @Synchronized fun stop(f: Film, why: String) { if (f in all) { f.said = why; kept() } }
    /** Once more, with what is really there of it. */
    @Synchronized fun go(f: Film) { file(f)?.let { f.got = minOf(f.got, it.length()) }; f.said = ""; kept() }
    @Synchronized fun next(): Film? = all.firstOrNull { it.from == LINK && it.arrived == 0L && it.said.isEmpty() && home(it.place) != null }

    @Synchronized fun keep(f: Film, keep: String): Boolean {
        if (keep !in KEEPS) return false
        f.keep = keep
        kept()
        return true
    }

    /** A subtitle put beside it. */
    @Synchronized fun sub(f: Film, name: String, b: ByteArray): String? {
        val d = dir(f) ?: return "فلش جدا شد"
        return try { File(d, Names.safe(name)).writeBytes(b); changed.value++; null } catch (e: IOException) { "ذخیره نشد" }
    }

    @Synchronized fun remove(f: Film): String? {
        val d = dir(f) ?: return "فلش این فیلم وصل نیست"
        all -= f; kept()
        d.deleteRecursively()
        return null
    }

    /** How far it was watched. The last minutes of a long film are its names. [on]: it still plays, and nobody need draw that anew. */
    @Synchronized fun reached(f: Film, at: Long, length: Long, on: Boolean) {
        f.at = at; f.length = length
        val was = f.seen
        if (ended(at, length)) { f.at = 0; if (f.seen == 0L) f.seen = maxOf(clock(), 1) }
        else if (f.keep == SEEN) f.seen = 0                  // begun again: it goes after this time
        kept(quietly = on && was == f.seen)
    }

    /** It is to stay after all. */
    @Synchronized fun stay(f: Film) { f.keep = NEVER; kept() }

    /** Called now and then: takes away those whose time has come, but not the one [on] the screen. Not while the clock is not right. */
    @Synchronized fun sweep(on: String?): List<Film> {
        val now = clock()
        if (now < sane) return emptyList()
        // they came while the box had no right clock: their days begin when it has one
        val lost = all.filter { it.arrived in 1 until sane || it.seen in 1 until sane }
        for (f in lost) { if (f.arrived in 1 until sane) f.arrived = now; if (f.seen in 1 until sane) f.seen = now }
        if (lost.isNotEmpty()) kept()
        // what a power cut left behind of ones that are gone
        // (on the box only: a flash may have been in another TV, and those are that one's)
        if (whole) home(BOX)?.listFiles()?.filter { d -> all.none { it.id == d.name } }?.forEach { it.deleteRecursively() }
        return all.filter { f -> f.id != on && (f.until ?: Long.MAX_VALUE) <= now && home(f.place) != null }.onEach { remove(it) }
    }

    fun json(): JSONArray = JSONArray(list().map { f ->
        JSONObject().put("id", f.id).put("title", f.title).put("name", f.name).put("size", f.size).put("got", f.got).put("state", f.state).put("said", f.said)
            .put("from", f.from).put("keep", f.keep).put("until", f.until ?: JSONObject.NULL).put("at", f.at).put("length", f.length).put("seen", f.seen > 0)
            .put("place", f.place).put("kind", Names.kind(f.name)).put("subs", if (f.arrived > 0) file(f)?.let { Folder.subs(it).size } ?: 0 else 0)
    })

    companion object {
        const val BOX = "box"
        const val PHONE = "phone"
        const val LINK = "link"
        const val READY = "ready"; const val COMING = "coming"; const val WAITING = "waiting"; const val STOPPED = "stopped"
        const val SEEN = "seen"; const val NEVER = "never"
        private val DAYS = mapOf("2d" to 2, "7d" to 7)
        /** In the order they are offered in. */
        val KEEPS = listOf(SEEN, "2d", "7d", NEVER)
        const val MAX = 300
        const val MAX_PIECE = 4 * 1024 * 1024
        /** Android itself falters on a full disk; a flash may be filled to its end. */
        const val RESERVE = 600_000_000L
        /** From the end of a film to its going: long enough to say it is to stay. */
        const val GRACE = 30 * 60_000L

        /** After a power cut the end of a file may never have reached the disk, whatever its length says. */
        fun sure(f: File): Long {
            if (!f.isFile) return 0
            val sure = maxOf(0, f.length() - MAX_PIECE)
            return try { RandomAccessFile(f, "rw").use { it.setLength(sure) }; sure } catch (e: IOException) { 0 }
        }

        const val TOO_LARGE = "این فلش فایل بزرگ‌تر از ۴ گیگ نمی‌گیرد. روی خود باکس بگذارش."
        fun noRoom(size: Long, free: Long, bin: Boolean) = "جا نیست: این ${Names.size(size)} است و ${Names.size(free)} جای خالی هست. " + if (bin) "سطل را در «فایل‌ها» خالی کن، یا چیزی را پاک کن." else "اول چیزی را پاک کن."
        fun full(bin: Boolean) = "جا تمام شد. " + (if (bin) "سطل را در «فایل‌ها» خالی کن" else "چیزی را پاک کن") + " و دوباره بزن."

        fun ended(at: Long, length: Long) = length > 0 && (at >= length * 95 / 100 || (length > 40 * 60_000 && length - at < 4 * 60_000))
    }
}
