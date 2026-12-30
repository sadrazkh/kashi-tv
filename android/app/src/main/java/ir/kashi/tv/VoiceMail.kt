package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.security.SecureRandom

/**
 * What the family says to the one before the TV: with their own voice, with their picture, or written (docs/api.md). Each lies in [dir] under
 * its id, all of them noted in one file beside them: what was not seen comes again after a power cut. [now]: Kashi's clock, not to be
 * believed before [sane]; [up]: one that nobody puts right. [free]: the room on the box. [why]: what keeps the TV from showing one at
 * this moment, or nothing. [later]: writes down what a press on the TV changed, which is not to wait for the box's slow memory.
 */
class VoiceMail(private val dir: File, private val now: () -> Long, private val sane: Long, private val up: () -> Long,
                private val free: () -> Long = { dir.usableSpace }, private val why: () -> String = { "" }, private val later: (() -> Unit) -> Unit = { it() }) : Voice {
    enum class State { COMING, WAITING, THERE, SEEN, BROKEN }

    /** [phone]: whose it is, and [from] its name at that time. [due]: since when it waits for the TV. [shown] and [seen]: when, 0 while it was not. */
    data class Mail(val id: String, val phone: String, val from: String, val video: Boolean, val size: Long, val seconds: Int, val at: Long,
                    val state: State = State.COMING, val due: Long = 0, val shown: Long = 0, val seen: Long = 0, val text: String = "") {
        val open get() = state == State.WAITING || state == State.THERE
    }

    private val notes = File(dir, "list.json")
    private var list: List<Mail> = emptyList()
    /** Of those on their way: how much is here, and when the last of it came, by [up]. */
    private val got = HashMap<String, Long>()
    private val touched = HashMap<String, Long>()
    /** Something is to be shown, or shown no more. */
    @Volatile var changed: () -> Unit = {}
    @Volatile override var n = System.currentTimeMillis(); private set          // goes on after a restart too

    init {
        list = read().filter { m ->
            if (m.state == State.COMING) { got[m.id] = Films.sure(file(m.id)); touched[m.id] = up(); true } else file(m.id).length() == m.size
        }
        for (f in dir.listFiles().orEmpty()) if (f != notes && list.none { it.id == f.name }) f.delete()
    }

    fun file(id: String) = File(dir, id)
    @Synchronized fun find(id: String): Mail? = list.firstOrNull { it.id == id }

    @Synchronized override fun list(phone: String): JSONObject {
        val mine = list.filter { it.phone == phone }.sortedByDescending { it.at }
        return JSONObject().put("now", now()).put("most", MOST).put("why", if (mine.any { it.state == State.WAITING }) why() else "").put("messages", JSONArray(mine.map {
            JSONObject().put("id", it.id).put("kind", if (it.text.isNotEmpty()) TEXT else if (it.video) VIDEO else SOUND).put("at", it.at).put("seconds", it.seconds).put("size", it.size)
                .put("got", got[it.id] ?: it.size).put("state", it.state.name.lowercase()).put("shown", it.shown).put("seen", it.seen).apply { if (it.text.isNotEmpty()) put("text", it.text) }
        }))
    }

    @Synchronized override fun begin(phone: String, from: String, kind: String, size: Long, seconds: Int): JSONObject {
        if (size > MOST) return no(tx("این پیام خیلی بزرگ است (${Names.size(size)}). تا ${Names.size(MOST)} می‌شود؛ کوتاه‌ترش کن.", "This message is too large (${Names.size(size)}). It can be up to ${Names.size(MOST)}; make it shorter."))
        full(size)?.let { return no(it) }
        if (!dir.isDirectory && !dir.mkdirs()) return no(Films.full(bin = false).toString())
        if (free() - size < SPARE) return no(Films.noRoom(size, maxOf(0, free() - SPARE), bin = false).toString())
        val m = Mail(newId(), phone, from, kind == VIDEO, size, seconds.coerceIn(0, 36_000), now())
        list = list + m
        got[m.id] = 0; touched[m.id] = up(); write()
        return JSONObject().put("id", m.id).put("got", 0)
    }

    /** One with nothing to come after it. */
    @Synchronized override fun write(phone: String, from: String, text: String): JSONObject {
        full(0)?.let { return no(it) }
        if (!dir.isDirectory && !dir.mkdirs()) return no(Films.full(bin = false).toString())
        val m = Mail(newId(), phone, from, false, 0, 0, now(), State.WAITING, now(), text = text)
        list = list + m; write(); changed()
        return JSONObject().put("id", m.id).put("got", 0)
    }

    private fun newId() = ByteArray(8).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }
    /** Makes room for one more of [size], or says why there is none. */
    private fun full(size: Long): String? {
        sweep()
        if (list.count { it.open || it.state == State.COMING } >= MANY) return tx("${Names.digits(MANY)} پیام هنوز دیده نشده. صبر کن تا دیده شوند، یا یکی را پاک کن.", "${Names.digits(MANY)} messages have not been seen yet. Wait until they are, or delete one.")
        // the oldest of those that were seen make room; one that was not is never given up for another
        val old = list.filter { !it.open && it.state != State.COMING }.sortedBy { it.at }.toMutableList()
        while (list.size >= MANY || list.sumOf { it.size } + size > ALL) drop(old.removeFirstOrNull() ?: return tx("جا برای این پیام نیست. یکی از پیام‌های ندیده را پاک کن.", "There is no room for this message. Delete one that has not been seen."))
        return null
    }

    @Synchronized override fun piece(phone: String, id: String, at: Long, b: ByteArray): JSONObject {
        val m = mine(phone, id) ?: return no(GONE)
        // the last piece of it may be asked for once more, when the answer to it was lost
        if (m.state != State.COMING) return JSONObject().put("got", m.size)
        val here = got[id] ?: 0
        if (at != here || b.isEmpty()) return JSONObject().put("got", here)
        if (at + b.size > m.size) return no(tx("این پیام عوض شده. دوباره بفرست.", "This message has changed. Send it again."))
        val whole = at + b.size == m.size
        try { RandomAccessFile(file(id), "rw").use { it.seek(at); it.write(b); if (whole || at / STEP != (at + b.size) / STEP) it.fd.sync() } } catch (e: IOException) { return no(Films.full(bin = false).toString()) }
        touched[id] = up()
        if (whole) { got.remove(id); touched.remove(id); change(id) { it.copy(state = State.WAITING, due = now()) }; changed() } else { got[id] = at + b.size; n++ }
        return JSONObject().put("got", at + b.size)
    }

    @Synchronized override fun again(phone: String, id: String): String? {
        val m = mine(phone, id) ?: return GONE
        if (m.state == State.COMING) return tx("این پیام هنوز کامل نرسیده", "This message has not arrived completely yet")
        change(id) { it.copy(state = State.WAITING, due = now(), shown = 0, seen = 0) }
        changed()
        return null
    }

    @Synchronized override fun remove(phone: String, id: String): String? {
        drop(mine(phone, id) ?: return GONE); write()
        changed()
        return null
    }

    /** The one whose turn it is. [idle]: the TV has nothing else on, and what was shown and not seen, before a power cut or under something else, may come again. */
    @Synchronized fun next(idle: Boolean): Mail? = list.filter { it.state == State.WAITING || idle && it.state == State.THERE }.minByOrNull { it.due }

    @Synchronized fun shown(id: String) = change(id, soon = true) { if (it.open) it.copy(state = State.THERE, shown = if (it.shown > 0) it.shown else now()) else it }
    /** Something else came over it before it was seen: it is the next one again. */
    @Synchronized fun wait(id: String) = change(id, soon = true) { if (it.open) it.copy(state = State.WAITING) else it }
    /** «دیدم» was pressed. What this box could not play stays so: nobody has seen it. */
    @Synchronized fun seen(id: String) = change(id, soon = true) { if (it.open) it.copy(state = State.SEEN, seen = now()) else it }
    @Synchronized fun broken(id: String) = change(id, soon = true) { it.copy(state = State.BROKEN) }

    /** Those older than a month, and those nothing more came of for an hour. */
    @Synchronized fun sweep() {
        val t = now(); val u = up()
        // what was written down by a wrong clock counts from now on
        if (t >= sane) list = list.map { if (it.at in sane..t) it else it.copy(at = t) }
        val over = list.filter { t >= sane && it.at + MONTH < t || it.state == State.COMING && (touched[it.id] ?: u) + HOUR < u }
        if (over.isNotEmpty()) { over.forEach(::drop); write() }
    }

    private fun mine(phone: String, id: String) = list.firstOrNull { it.id == id && it.phone == phone }
    private fun drop(m: Mail) { file(m.id).delete(); got.remove(m.id); touched.remove(m.id); list = list.filter { it.id != m.id } }
    private fun change(id: String, soon: Boolean = false, f: (Mail) -> Mail) { val next = list.map { if (it.id == id) f(it) else it }; if (next != list) { list = next; write(soon) } }
    private fun no(why: String) = JSONObject().put("error", why)

    /** The power may go at any moment: the old notes are there until the new ones are. */
    private fun write(soon: Boolean = false) {
        n++
        val mine = ++version
        val a = JSONArray(list.map {
            JSONObject().put("id", it.id).put("phone", it.phone).put("from", it.from).put("video", it.video).put("size", it.size).put("seconds", it.seconds).put("at", it.at)
                .put("state", it.state.name).put("due", it.due).put("shown", it.shown).put("seen", it.seen).put("text", it.text)
        })
        if (soon) later { write(a, mine) } else write(a, mine)
    }

    private var version = 0L
    private var written = 0L
    private val pen = Any()
    /** What was to be written later may be older than what is there by then. */
    private fun write(a: JSONArray, version: Long): Unit = synchronized(pen) {
        if (version <= written) return@synchronized
        written = version
        val fresh = File(dir, "list.new")
        try {
            FileOutputStream(fresh).use { it.write(a.toString().toByteArray()); it.fd.sync() }
            if (!fresh.renameTo(notes)) { notes.delete(); fresh.renameTo(notes) }
        } catch (e: IOException) { fresh.delete() }                    // full: it is still known until the next start
    }

    private fun read(): List<Mail> = try {
        val a = JSONArray(notes.readText())
        (0 until a.length()).map { a.getJSONObject(it) }.filter { ID.matches(it.getString("id")) }.map {
            Mail(it.getString("id"), it.getString("phone"), it.getString("from"), it.getBoolean("video"), it.getLong("size"), it.getInt("seconds"), it.getLong("at"),
                State.valueOf(it.getString("state")), it.getLong("due"), it.getLong("shown"), it.getLong("seen"), it.optString("text"))
        }
    } catch (e: Exception) { emptyList() }

    companion object {
        const val SOUND = "sound"
        const val VIDEO = "video"
        const val TEXT = "text"
        /** The most one may have, all together, and what stays free on the box beside them. */
        const val MOST = 200L * 1000 * 1000
        private const val ALL = 500L * 1000 * 1000
        private const val SPARE = 300L * 1000 * 1000
        /** So much at most is still on its way to the box's memory when the last piece comes. */
        private const val STEP = 8L * 1000 * 1000
        const val MANY = 30
        private const val HOUR = 3_600_000L
        private const val MONTH = 30 * 24 * HOUR
        private val ID = Regex("[0-9a-f]{16}")
        private val GONE get() = tx("این پیام دیگر روی باکس نیست", "This message is no longer on the box")
    }
}
