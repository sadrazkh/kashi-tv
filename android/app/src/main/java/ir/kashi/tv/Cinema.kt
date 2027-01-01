package ir.kashi.tv

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.media.AudioManager
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.content.FileProvider
import com.irnetfree.vpn.core.Store
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.InetSocketAddress
import java.net.Proxy

/** The films and files of the box, as the phones and the TV's own screen use them. */
class Cinema(private val ctx: Context, private val parts: Kashi.Parts, private val prefs: SharedPreferences) : Shelf {
    val places = Places(ctx, parts.shell)
    val films = Films(prefs.getString("films", null), { prefs.edit().putString("films", it).apply() }, parts.clock::ms, BuildConfig.BUILT_AT,
        bin = { places.find(it)?.let(parts.box.cabinet::binned) == true }) { places.find(it)?.films?.also { d -> d.mkdirs() } }
    private val fetch = Fetch(films, { bytes, vpn -> parts.usage.sums.took(Usage.FILMS, bytes, vpn) }, { where(it) }, { beside(it) }) {
        if (VpnState.state.value != ConnState.CONNECTED) null
        else Kashi.onMain { Store.get(ctx).settings.socksPort }.takeIf { it > 0 }?.let { Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", it)) }
    }
    val pictures = Pictures(File(ctx.cacheDir, "pictures"))
    val player = Player(ctx)
    val archive = Archive(File(ctx.filesDir, "archive.json"), File(ctx.cacheDir, "posters"), object : Archive.Kept {
        private val own by lazy { ctx.getSharedPreferences("archive", Context.MODE_PRIVATE) }
        override fun get(name: String): String? = own.getString(name, null)
        override fun put(name: String, value: String?) = own.edit().putString(name, value).apply()
    }, ArchiveWeb, here = { part ->
        films.of(part)?.let { f -> JSONObject().put("film", f.id).put("state", f.state).put("got", f.got).put("size", f.size).put("said", f.said) }
    }) { from, to ->
        // as tall as it is ever shown, on the TV and on a phone
        Pictures.small(from, 540)?.let { b -> if (b.height > 540) Bitmap.createScaledBitmap(b, maxOf(1, b.width * 540 / b.height), 540, true) else b }?.let { b -> to.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 82, it) } } == true
    }

    /**
     * The films' screen: at [place], in the folder [path]; an empty place: Kashi's own films. [item]: the one that is
     * looked at closer, and [sure]: whether it is to go is being asked. [from]: the one to go on from.
     * In the archive (Archive.PLACE) [path] is the film or series that is looked at, and [item] the group that was chosen.
     */
    data class At(val place: String = "", val path: String = "", val item: String = "", val sure: Boolean = false, val from: String = "")
    /** Null: it is not on the TV. */
    val screen = MutableStateFlow<At?>(null)
    /** A picture that is shown, with the others of its folder. */
    val picture = MutableStateFlow<File?>(null)

    /** The film's own few choices are open over it. */
    val menu = MutableStateFlow(false)

    /** One step back on the TV. False: nothing of this is on. */
    fun back(): Boolean {
        val at = screen.value
        when {
            player.show.value != null -> if (menu.value) menu.value = false else player.close()
            picture.value != null -> picture.value = null
            at == null -> return false
            at.sure -> screen.value = at.copy(sure = false)
            at.place == Archive.PLACE && at.path.isNotEmpty() -> screen.value = at.copy(path = "", from = at.path)
            at.item.isNotEmpty() -> screen.value = at.copy(item = "", from = at.item)
            at.path.isNotEmpty() -> screen.value = At(at.place, at.path.substringBeforeLast('/', ""), from = at.path)
            else -> screen.value = null
        }
        return true
    }

    // ---- how far each file was watched that is not one of Kashi's

    private val marks = LinkedHashMap<String, Pair<Long, Long>>().apply {
        runCatching { JSONArray(prefs.getString("marks", "[]")) }.getOrNull()?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { put(it.getString(0), it.getLong(1) to it.getLong(2)) } }
    }
    /** (at, length); at the end: (length, length). */
    fun mark(place: String, path: String): Pair<Long, Long>? = synchronized(marks) { marks["$place/$path"] }
    private fun mark(place: String, path: String, at: Long, length: Long) = synchronized(marks) {
        marks.remove("$place/$path"); marks["$place/$path"] = (if (Films.ended(at, length)) length else at) to length
        while (marks.size > 300) marks.remove(marks.keys.first())
        keepMarks()
    }
    /** A file, or a folder with some, has another place and path now. */
    fun moved(from: String, to: String) = synchronized(marks) {
        for (k in marks.keys.filter { it == from || it.startsWith("$from/") }) marks.remove(k)?.let { marks[to + k.removePrefix(from)] = it }
        keepMarks()
    }
    private fun keepMarks() {
        prefs.edit().putString("marks", JSONArray(marks.map { (k, v) -> JSONArray(listOf(k, v.first, v.second)) }).toString()).apply()
    }

    // ---- for the phones

    override fun brief(): JSONObject = JSONObject().put("n", films.changed.value * 31 + places.now.value.hashCode()).put("playing", player.json ?: JSONObject.NULL).put("archive", archive.brief() ?: JSONObject.NULL)

    override fun archive(from: Int, q: String, group: String): JSONObject = archive.json(from, q, group)
    override fun archived(id: String): JSONObject? = archive.json(id)
    override fun poster(id: String): ByteArray? = archive.poster(id)?.readBytes()
    override fun archiveAt(url: String): JSONObject = archive.address(url)
    override fun archiveAgain(): JSONObject = archive.look()

    /** One film or part of the archive, or what of a [season] (from 0) is not seen yet, onto the box: then it plays with no internet. It goes once it was watched. */
    override fun archiveKeep(id: String, season: Int): JSONObject {
        val (item, part) = archive.plays(id) ?: return no(GONE)
        val all = if (season < 0) listOf(part) else item.seasons.getOrNull(season)?.parts ?: return no(GONE)
        val can = all.filter { it.type != Catalogue.HLS }
        if (can.isEmpty()) return no(tx("این تکه‌تکه پخش می‌شود و نمی‌شود نگهش داشت", "This one is streamed in pieces and can’t be kept"))
        var n = 0
        for (p in can.filter { archive.far(it.id)?.third != true }.ifEmpty { can }) {
            if (films.of(p.id)?.arrived ?: 0L > 0L) continue
            val ending = runCatching { Fetch.nameOf(null, java.net.URL(p.url), "") }.getOrNull()?.takeIf(Names::plays)?.let(Names::ending) ?: "mp4"
            val (_, inTheWay) = films.add("${item.titleOf(p)}.$ending", 0, Films.ARCHIVE, p.url, Films.SEEN, Films.BOX, p.id)
            if (inTheWay != null) { if (n == 0) return no(inTheWay); break }
            n++
        }
        return JSONObject().put("added", n)
    }
    /** The archive may give it another address by now, with another key. */
    private fun where(f: Films.Film): String = archive.part(f.of)?.second?.url ?: f.url
    /** Its subtitles come before it. What of them does not is asked for again when it plays. */
    private fun beside(f: Films.Film) {
        val part = archive.part(f.of)?.second ?: return
        for (s in archive.subs(part, File(ctx.cacheDir, "kept-subs"))) films.sub(f, s.name, s.readBytes())
    }
    /** This part of the archive, as a file on the box; null: not all of it is there. */
    fun here(part: String): File? = films.of(part)?.takeIf { it.arrived > 0 }?.let(films::file)?.takeIf { it.isFile }

    override fun all(): JSONObject = JSONObject().put("may", places.may()).put("films", films.json()).put("playing", player.json ?: JSONObject.NULL)
        .put("places", JSONArray(places.now.value.map { p ->
            JSONObject().put("id", p.id).put("name", p.name.toString()).put("free", if (p.films == null) p.root.usableSpace else films.free(p.id)).put("total", p.root.totalSpace)
                .put("write", p.films != null && (p.box || p.write)).put("box", p.box)
        }))

    override fun link(url: String, keep: String, place: String): JSONObject = fetch.begin(url, keep, place)

    override fun begin(name: String, size: Long, keep: String, place: String, film: String): JSONObject {
        if (film.isNotEmpty()) {
            val f = films.find(film) ?: return no(GONE)
            if (Names.kind(name) != Names.SUB || size > Films.MAX_PIECE) return no(tx("این زیرنویس نیست", "This is not a subtitle"))
            subs[SUB + film] = Names.safe(name)
            return JSONObject().put("id", SUB + film).put("got", 0).also { Log.i(TAG, "a subtitle for ${f.id}") }
        }
        if (!Names.plays(name)) return no(tx("این فیلم یا آهنگ نیست", "This is not a film or a song"))
        if (places.find(place)?.let { places.tooLarge(it, size) } == true) return no(Films.TOO_LARGE.toString())
        val (f, inTheWay) = films.add(name, size, Films.PHONE, "", keep, place)
        return if (f == null) no(inTheWay!!) else JSONObject().put("id", f.id).put("got", f.got)
    }
    /** The names of the subtitles on their way: each comes in one piece. */
    private val subs = java.util.concurrent.ConcurrentHashMap<String, String>()

    override fun piece(id: String, at: Long, b: ByteArray): JSONObject {
        subs[id]?.let { name ->
            val f = films.find(id.removePrefix(SUB)) ?: return no(GONE)
            films.sub(f, name, b)?.let { return no(it) }
            subs.remove(id)
            return JSONObject().put("got", b.size)
        }
        val f = films.find(id) ?: return no(GONE)
        films.piece(f, at, b)?.let { return no(it.toString()) }
        return JSONObject().put("got", f.got)
    }

    override fun again(id: String): String? { films.go(films.find(id) ?: return GONE); return null }
    override fun keep(id: String, keep: String): String? { val f = films.find(id) ?: return GONE; return if (films.keep(f, keep)) null else tx("نگفتی کی پاک شود", "You didn’t say when to delete it") }
    override fun remove(id: String): String? {
        val f = films.find(id) ?: return GONE
        if (player.show.value?.let { it.id == id || f.of.isNotEmpty() && it.id == f.of && it.file != null } == true) Kashi.onMain { player.close() }
        return films.remove(f)
    }

    override fun picture(id: String, place: String, path: String): ByteArray? {
        val f = if (id.isNotEmpty()) films.find(id)?.takeIf { it.arrived > 0 }?.let(films::file) else fileAt(place, path)
        return f?.takeIf { it.isFile && Names.kind(it.name) in listOf(Names.VIDEO, Names.SOUND, Names.PICTURE) }?.let(pictures::of)?.readBytes()
    }

    private fun fileAt(place: String, path: String): File? = places.find(place)?.takeIf { places.allow() }?.let { Folder.find(it.root, path) }

    override fun files(place: String, path: String): JSONObject {
        if (!places.allow()) return no(tx("کاشی هنوز اجازه‌ی دیدن فایل‌ها را ندارد", "Kashi isn’t allowed to see the files yet"))
        val p = places.find(place) ?: return no(tx("این فلش دیگر وصل نیست", "This USB drive is no longer plugged in"))
        val all = Folder.list(p.root, path) ?: return no(tx("این پوشه باز نشد", "This folder didn’t open"))
        return JSONObject().put("path", path.trim('/')).put("write", p.write).put("entries", JSONArray(all.map { e ->
            JSONObject().put("name", e.file.name).put("title", e.title).put("path", e.path).put("dir", e.kind == Names.FOLDER).put("kind", e.kind).put("size", e.size)
        }))
    }

    /** Into the bin of that place, and off the screen. */
    override fun removeFile(place: String, path: String): String? {
        val p = places.find(place)?.takeIf { places.allow() } ?: return tx("این فلش دیگر وصل نیست", "This USB drive is no longer plugged in")
        val f = Folder.find(p.root, path) ?: return Folder.GONE.toString()
        if (player.show.value?.file?.path?.startsWith(f.path) == true) Kashi.onMain { player.close() }
        return parts.box.cabinet.throwAway(place, listOf(path))
    }

    /** On the TV, from a phone or from the TV itself. */
    override fun play(id: String, place: String, path: String, url: String, start: Boolean): String? {
        if (!parts.lock.lets(Lock.FILMS) { play(id, place, path, url, start) }) return null
        val now = when {
            Archive.has(id) -> {
                val (item, part) = archive.plays(id) ?: return GONE
                val file = here(part.id); val kept = if (file != null) films.of(part.id) else null
                val subs = file?.let(::subsOf).orEmpty().ifEmpty { archive.subs(part, File(ctx.cacheDir, "archive-subs")) }
                Player.Show(part.id, item.titleOf(part), file, if (file == null) part.url else "", subs, if (file == null) part.type else "") { at, length, on ->
                    archive.reached(part.id, at, length, on); kept?.let { films.reached(it, at, length, on) }
                } to archive.at(part.id)
            }
            id.isNotEmpty() -> {
                val f = films.find(id) ?: return GONE
                // the archive knows how far it was watched, and what comes after it
                if (here(f.of) != null && archive.part(f.of) != null) return play(f.of, "", "", "", start)
                if (f.arrived == 0L) return tx("هنوز کامل نرسیده", "It hasn’t fully arrived yet")
                val file = films.file(f)?.takeIf { it.isFile } ?: return tx("فلش این فیلم وصل نیست", "This film’s USB drive isn’t plugged in")
                Player.Show(id, Names.both { f.title }, file, "", subsOf(file)) { at, length, on -> films.reached(f, at, length, on) } to f.at
            }
            url.isNotEmpty() -> Fetch.nameOf(null, java.net.URL(url), "").let { name -> Player.Show("", Names.both { Names.title(name) }, null, url, emptyList()) { _, _, _ -> } to 0L }
            else -> {
                if (!places.allow()) return tx("کاشی هنوز اجازه‌ی دیدن فایل‌ها را ندارد", "Kashi isn’t allowed to see the files yet")
                val f = fileAt(place, path)?.takeIf { it.isFile } ?: return Folder.GONE.toString()
                when (Names.kind(f.name)) {
                    Names.PICTURE -> return show { picture.value = f }
                    Names.APP -> return f.inputStream().use { parts.box.installer.file(it, f.length()) }
                    Names.VIDEO, Names.SOUND -> {}
                    else -> return tx("این فایل را نمی‌شود پخش کرد", "This file can’t be played")
                }
                val p = Folder.pathOf(places.find(place)!!.root, f)
                Player.Show("", Names.both { if (Names.kind(f.name) == Names.VIDEO) Names.title(f.name) else Names.stem(f.name) }, f, "", subsOf(f)) { at, length, _ -> mark(place, p, at, length) } to (mark(place, p)?.takeIf { it.first < it.second }?.first ?: 0L)
            }
        }
        // a little before where it was left: one finds the way back into it
        return show { picture.value = null; menu.value = false; player.open(now.first, if (start) 0 else maxOf(0, now.second - 5_000)) }
    }

    /** Kashi's own screen first, then what is to be on it. */
    private fun show(what: () -> Unit): String? {
        parts.box.toFront()?.let { return it }
        Kashi.onMain { Kashi.shut.value = null; Kashi.slides.value = false; Kashi.leaving.value = false; Kashi.allApps.value = false; what() }
        return null
    }

    /** The films' screen; the archive as long as it has an address, else Kashi's own films. */
    fun showArchive(): String? = showFilms(if (archive.set) At(Archive.PLACE) else At())
    fun showFilms(at: At = At()): String? = if (parts.lock.lets(Lock.FILMS) { showFilms(at) }) show { player.close(); picture.value = null; screen.value = at } else null

    /** What comes after the one on the screen, and how it is put on. [goesOn]: it is the next part of the same series. */
    class Next(val title: String, val goesOn: Boolean, val play: () -> String?)
    /** The next part of a series comes by itself. */
    val goesOn = MutableStateFlow(prefs.getBoolean("goesOn", true))
    fun goesOn(on: Boolean) { prefs.edit().putBoolean("goesOn", on).apply(); goesOn.value = on }
    /** It came by itself. After some hours of that with nobody seen the TV asks whether anybody is there. */
    fun goOn(n: Next): String? = n.play().also { if (it == null) parts.daily.wentOn() }
    /** The one after it in its folder, or in its series of the archive. */
    fun next(): Next? = player.show.value?.let { s ->
        if (Archive.has(s.id)) archive.after(s.id)?.let { (item, part) -> Next(if (item.seasons.size > 1) archive.partOf(item, part) else part.title, true) { play(part.id, "", "", "", start = false) } }
        else s.file?.takeIf { s.id.isEmpty() }?.let { film -> Folder.next(film)?.let { f -> Next(Names.title(f.name), Folder.goesOn(film, f)) { playFile(f) } } }
    }
    fun playFile(f: File): String? {
        val p = places.now.value.filter { f.path.startsWith(it.root.canonicalPath + "/") }.maxByOrNull { it.root.path.length } ?: return Folder.GONE.toString()
        return play("", p.id, Folder.pathOf(p.root, f), "", start = false)
    }

    /** In an encoding the player reads, and with what it takes for a subtitle's name. */
    private fun subsOf(film: File): List<File> = Folder.subs(film).mapNotNull { f ->
        if (f.length() > 5_000_000) return@mapNotNull null
        runCatching { File(ctx.cacheDir, "subs").also { it.mkdirs() }.let { d -> File(d, f.name).apply { writeText(Names.words(f.readBytes())) } } }.getOrNull()
    }

    /** With another player of the box, for what Kashi's own cannot do. Null: it is on. */
    fun elsewhere(): String? {
        val f = player.show.value?.file ?: return tx("فقط فایل‌ها را می‌شود با برنامه‌ی دیگر باز کرد", "Only files can be opened in another app")
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", f)
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "video/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (i.resolveActivity(ctx.packageManager) == null) return tx("پخش‌کننده‌ی دیگری روی باکس نیست. «VLC» را نصب کن.", "There is no other player on the box. Install “VLC”.")
        return parts.box.view(i)
    }

    override fun player(what: String, n: Long): String? {
        if (player.show.value == null) return tx("چیزی پخش نمی‌شود", "Nothing is playing")
        Kashi.onMain {
            when (what) {
                "play" -> player.pause(false)
                "pause" -> player.pause(true)
                "stop" -> player.close()
                "seek" -> player.seek(n)
                "by" -> player.by(n)
                "sub" -> player.sub(n.toInt())
                "sound" -> player.sound(n.toInt())
                else -> return@onMain tx("این کار را نمی‌شناسم", "I don’t know how to do that")
            }
            null
        }?.let { return it }
        return null
    }

    // ---- kept up by the service

    private var first = true
    /** Every few seconds: what was plugged in or pulled out, and what is to go. */
    fun look() {
        val changed = places.follow()
        for (p in changed) films.back(p.id)
        val new = changed.filter { !it.box }
        val there = places.now.value.map { it.root.canonicalPath } + places.now.value.map { it.root.path }
        player.show.value?.file?.let { f -> if (f.path.startsWith("/storage/") && there.none { f.path.startsWith("$it/") }) Kashi.onMain { player.close() } }
        screen.value?.let { if (it.place.isNotEmpty() && it.place != Archive.PLACE && places.find(it.place) == null) screen.value = At() }
        // one that was in all the while is no news, and after a power cut Android finds it a moment late; and nobody's film is broken into for it
        if (!first && SystemClock.elapsedRealtime() > 180_000 && new.isNotEmpty() && parts.lock.lock.why(Lock.FILMS) == null && player.show.value == null && !ctx.getSystemService(AudioManager::class.java).isMusicActive && ctx.getSystemService(PowerManager::class.java).isInteractive && Kashi.message.value == null)
            showFilms(At(new.last().id))?.let { Log.i(TAG, "plugged in: $it") }
        first = false
        for (f in films.sweep(player.show.value?.id)) Log.i(TAG, "its time had come: ${f.id}")
        archive.due()
    }

    /** Brings films from links, for as long as there are some; then how long to wait. */
    fun work(): Long {
        if (films.next() == null) return 2_000L
        val awake = ctx.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kashi:film")
        awake.acquire(6 * 3_600_000L)
        try { return fetch.work() ?: 2_000L } finally { if (awake.isHeld) awake.release() }
    }

    private fun no(why: String) = JSONObject().put("error", why)

    companion object {
        private const val TAG = "Cinema"
        private const val SUB = "sub-"
        /** Said at once, to the one who asks. */
        private val GONE get() = tx("این فیلم دیگر نیست", "This film is gone")
    }
}

/** Lends one film to another player. */
class LentFiles : FileProvider()
