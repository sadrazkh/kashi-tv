package ir.kashi.tv

import android.content.Context
import android.os.Environment
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** The files of the box and its flashes, for the phones to put in order. What is done to them is in Filing, Move, Bin and Incoming; here is what the box says to it. */
class FileCabinet(private val ctx: Context, private val parts: Kashi.Parts) : Cabinet {
    private val prefs = ctx.getSharedPreferences("kashi", Context.MODE_PRIVATE)
    private val cinema get() = parts.cinema
    private val places get() = cinema.places
    /** Another number: the files are others. It begins with another one at each start. */
    private val changed = AtomicInteger((System.currentTimeMillis() / 1000).toInt())

    override fun brief(): JSONObject = JSONObject().put("n", changed.get() * 31 + places.now.value.hashCode()).put("job", job?.json ?: lost?.let(::ended) ?: JSONObject.NULL)

    // ---- what there is

    override fun list(place: String, path: String): JSONObject = told {
        val p = place(place)
        JSONObject().put("path", path.trim('/')).put("write", p.write).put("free", room(p)).put("total", p.root.totalSpace).put("entries", JSONArray(Filing.list(p.root, path).map { it.json() }))
    }

    override fun find(place: String, q: String): JSONObject = told {
        val (all, more) = Filing.find(place(place).root, q, 12_000)
        JSONObject().put("entries", JSONArray(all.map { it.json() })).put("more", more)
    }

    override fun take(place: String, path: String, at: Long): ByteArray? {
        val f = places.find(place)?.takeIf { places.allow() }?.let { Folder.find(it.root, path) }?.takeIf { it.isFile } ?: return null
        return runCatching { RandomAccessFile(f, "r").use { r -> ByteArray(minOf(Api.PIECE.toLong(), maxOf(0, r.length() - at)).toInt()).also { r.seek(at); r.readFully(it) } } }.getOrNull()
    }

    // ---- put in order

    override fun folder(place: String, path: String, name: String): String? = done { Filing.folder(writable(place).root, path, name) }

    override fun rename(place: String, path: String, name: String): String? = done {
        val p = writable(place); val f = idle(Filing.at(p.root, path))
        moved(p, f, p, Filing.rename(p.root, path, name))
    }

    @Volatile private var job: Move? = null
    /** One that Android or the power ended, until something else is begun: it knows no more than its name. */
    @Volatile private var lost: JSONObject? = prefs.getString("filing", null)?.let { s -> runCatching { JSONObject(s) }.getOrNull() }

    private fun ended(o: JSONObject) = JSONObject(o.toString()).put("said", tx("کاشی یا باکس وسط کار خاموش شد. چیزی گم نشده؛ آنچه نرسیده سر جای خودش است.", "Kashi or the box went off in the middle. Nothing is lost; what didn't arrive is where it was."))

    override fun move(place: String, paths: List<String>, to: String, into: String, copy: Boolean): String? {
        val m = try { start(place(place), paths, writable(to), into, copy) } catch (e: No) { return e.message }
        // what cannot be done at all is said at once, to the one who asks
        m.begun.await(4, TimeUnit.SECONDS)
        if (!m.over || m.said.isEmpty()) return null
        if (job === m) job = null
        return m.said
    }

    @Synchronized private fun start(p: Places.Place, paths: List<String>, to: Places.Place, into: String, copy: Boolean): Move {
        if (job?.over == false) throw No(Words("یک کار دیگر هنوز تمام نشده. صبر کن، یا نگهش دار.", "Something else isn't finished yet. Wait, or stop it."))
        if (!copy && !p.write) throw No { tx("$READ_ONLY از آن فقط می‌شود کپی کرد.", "$READ_ONLY You can only copy from it.") }
        val dir = Filing.folderAt(to.root, into)
        val all = paths.map { Filing.at(p.root, it) }.distinct()
        // what lies in another one that was chosen goes with it
        val files = all.filter { f -> all.none { f.path.startsWith(it.path + "/") } }
        for (f in files) {
            if (dir == f || dir.path.startsWith(f.path + "/")) throw No(Words("پوشه را نمی‌شود توی خودش گذاشت", "A folder can't go inside itself"))
            if (!copy && f.parentFile == dir) throw No { tx("${Filing.quoted(f.name)} همین حالا همین‌جاست", "${Filing.quoted(f.name)} is already here") }
            if (!copy) idle(f)
        }
        val m = Move(files, dir, copy, p.id == to.id, File(to.root, "${Filing.OWN}/parts/${System.nanoTime()}"), to.id,
            { size -> room(to).let { free -> if (size <= free) null else Films.noRoom(size, free, binned(to)) } }, { !places.tooLarge(to, it) }, { why(it, p, to) }, { a, b -> moved(p, a, to, b) })
        job = m; lost = null
        prefs.edit().putString("filing", m.json.toString()).commit()
        thread(name = "filing") {
            val awake = ctx.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kashi:files")
            awake.acquire(12 * 3_600_000L)
            try { m.run() } finally {
                if (awake.isHeld) awake.release()
                prefs.edit().remove("filing").apply()
                synchronized(this) { tidy(to); if (job === m && m.said.isEmpty()) job = null }
                changed.incrementAndGet()
                Log.i(TAG, "moved or copied: ${m.said.ifEmpty { "done" }}")
            }
        }
        return m
    }

    override fun stop(): String? {
        job?.let { if (it.over) job = null else it.stop() }
        lost = null
        return null
    }

    // ---- the bin

    override fun bin(): JSONObject = told {
        val now = parts.clock.ms()
        JSONObject().put("bin", JSONArray(binned().sortedByDescending { it.second.at }.map { (p, i) ->
            // its week begins once the box knows what day it is
            val at = i.at.takeIf { it in BuildConfig.BUILT_AT..now } ?: now
            JSONObject().put("id", i.id).put("name", i.file.name).put("place", p.id).put("from", i.from).put("dir", i.file.isDirectory).put("size", i.size).put("at", at).put("until", at + Bin.WEEK)
        }))
    }

    override fun throwAway(place: String, paths: List<String>): String? = done {
        val p = writable(place)
        for (f in paths.map { idle(Filing.at(p.root, it)) }) if (f.exists()) bin(p).put(f)
    }

    override fun bringBack(ids: List<String>): String? = done { for ((p, i) in binned(ids)) bin(p).back(i) }

    override fun empty(ids: List<String>): String? = done {
        for ((p, i) in binned(ids)) bin(p).drop(i)
        later.execute { clear() }
    }

    private fun bin(p: Places.Place) = Bin(p.root, parts.clock::ms, BuildConfig.BUILT_AT)
    /** There is something in it that takes room. */
    fun binned(p: Places.Place) = bin(p).list().isNotEmpty()
    /** These of it; none named: all. */
    private fun binned(ids: List<String> = emptyList()): List<Pair<Places.Place, Bin.Item>> {
        if (!places.allow()) throw No(NOT_ALLOWED)
        val all = places.now.value.flatMap { p -> bin(p).list().map { p to it } }
        return if (ids.isEmpty()) all else all.filter { it.second.id in ids }.ifEmpty { throw No(Words("این دیگر در سطل نیست", "This is no longer in the bin")) }
    }

    // ---- from a phone

    private val coming = ConcurrentHashMap<String, Incoming>()

    @Synchronized override fun begin(place: String, path: String, name: String, size: Long): JSONObject = told {
        val p = writable(place)
        Filing.folderAt(p.root, path)
        if (places.tooLarge(p, size)) throw No(Films.TOO_LARGE)
        val key = Incoming.key(path.trim('/'), Names.safe(name), size); val id = "$place-$key"
        val now = coming[id]?.takeIf { !it.whole } ?: on(p) { Incoming.begin(p.root, key, path.trim('/'), Names.safe(name), size) }
        val free = room(p) - coming.filter { (k, c) -> k != id && k.substringBeforeLast('-') == place }.values.sumOf { it.left }
        if (now.left > free) throw No(Films.noRoom(now.left, maxOf(0, free), binned(p)))
        coming[id] = now
        JSONObject().put("id", id).put("got", now.got)
    }

    override fun piece(id: String, at: Long, b: ByteArray): JSONObject = told {
        val p = place(id.substringBeforeLast('-'))
        val f = coming[id] ?: Incoming.open(p.root, id.substringAfterLast('-'))?.also { coming[id] = it } ?: throw No(Folder.GONE)
        on(p) { f.piece(at, b) }
        if (f.whole) { tidy(p); changed.incrementAndGet() }
        JSONObject().put("got", f.got)
    }

    // ---- kept up by the service

    private val later = Executors.newSingleThreadExecutor()
    private var seen = emptyList<Places.Place>()
    private var swept = 0L

    /** Every few seconds: what a power cut or a pulled flash left half done goes when its place is there again, and now and then what has been in the bin for a week. */
    @Synchronized fun look() {
        val now = places.now.value; val at = SystemClock.elapsedRealtime()
        seen = seen.filter { it in now }
        if (job?.over == false || !places.may() || (seen.size == now.size && at - swept < 600_000)) return
        seen = now; swept = at
        for ((id, _) in coming.filter { (k, _) -> now.none { it.id == k.substringBeforeLast('-') } }) coming.remove(id)
        for (p in now) File(p.root, "${Filing.OWN}/parts").listFiles()?.forEach { f -> File(p.root, "${Filing.OWN}/gone").let { it.mkdirs(); f.renameTo(File(it, f.name)) } }
        later.execute { clear(week = true) }
    }

    private fun clear(week: Boolean = false) {
        for (p in places.now.value) runCatching {
            if (week) synchronized(this) { Incoming.sweep(p.root, parts.clock.ms(), BuildConfig.BUILT_AT); if (bin(p).sweep()) changed.incrementAndGet() }
            bin(p).clear()
            tidy(p)
        }.onFailure { Log.w(TAG, "clearing", it) }
        if (!week) changed.incrementAndGet()                 // there is more room now
    }

    // ----

    private fun place(id: String): Places.Place = if (!places.allow()) throw No(NOT_ALLOWED) else places.find(id) ?: throw No(Words("این فلش دیگر وصل نیست", "This USB drive is no longer plugged in"))
    private fun writable(id: String): Places.Place = place(id).also { if (!it.write) throw No(READ_ONLY) }
    private fun room(p: Places.Place) = if (p.films == null) p.root.usableSpace else cinema.films.free(p.id)

    /** Nobody is in the middle of it: neither the one before the TV nor the move that is on. */
    private fun idle(f: File): File {
        if (cinema.player.show.value?.file?.let { it == f || it.path.startsWith(f.path + "/") } == true) throw No { tx("${Filing.quoted(f.name)} همین حالا روی تلویزیون پخش می‌شود. اول آن را ببند.", "${Filing.quoted(f.name)} is playing on the TV right now. Close it first.") }
        if (job?.has(f) == true) throw No { tx("${Filing.quoted(f.name)} دارد جابه‌جا می‌شود. صبر کن تا تمام شود.", "${Filing.quoted(f.name)} is being moved. Wait until it's done.") }
        return f
    }
    /** How far it was watched goes with it. */
    private fun moved(p: Places.Place, a: File, to: Places.Place, b: File) = cinema.moved("${p.id}/${Folder.pathOf(p.root, a)}", "${to.id}/${Folder.pathOf(to.root, b)}")

    /** Pulled out: Android says so before the files fail, and may leave an empty folder where it was. */
    private fun gone(p: Places.Place) = !p.box && (Environment.getExternalStorageState(p.root) != Environment.MEDIA_MOUNTED || p.root.list().isNullOrEmpty())

    private fun why(e: Exception, vararg on: Places.Place): Words {
        Log.w(TAG, "files", e)
        val m = e.message.orEmpty(); val bin = binned(on.last())
        return when {
            on.any { gone(it) } || listOf("EIO", "ENODEV", "ENOTCONN", "ENXIO").any { it in m } -> Words("فلش جدا شد. چیزی گم نشده؛ آنچه نرسیده سر جای خودش است.", "The USB drive was pulled out. Nothing is lost; what didn't arrive is where it was.")
            "EFBIG" in m || "too large" in m -> Films.TOO_LARGE
            "ENOSPC" in m || "No space" in m -> Films.full(bin)
            else -> Words("نشد. اصلش سر جای خودش است. دوباره بزن.", "That didn't work. The original is where it was. Try again.")
        }
    }

    private fun <T> on(p: Places.Place, f: () -> T): T = try { f() } catch (e: IOException) { throw e as? No ?: No(why(e, p)) }
    /** Not under a move that is making its folder. */
    @Synchronized private fun tidy(p: Places.Place) { if (job?.over != false) Filing.tidy(p.root) }

    private fun told(f: () -> JSONObject): JSONObject = try { f() } catch (e: No) { JSONObject().put("error", e.message) }
    @Synchronized private fun done(f: () -> Unit): String? = try { f(); null } catch (e: No) { e.message } finally { changed.incrementAndGet() }

    private companion object {
        const val TAG = "Files"
        val NOT_ALLOWED = Words("کاشی هنوز اجازه‌ی دیدن فایل‌ها را ندارد", "Kashi isn't allowed to see the files yet")
        val READ_ONLY = Words("این اندروید نمی‌گذارد برنامه‌ها چیزی را روی فلش عوض کنند.", "This Android doesn't let apps change anything on a USB drive.")
    }
}
