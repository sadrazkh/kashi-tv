package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject

/**
 * What comes on the TV by itself at its hour, each day or on some of them (docs/api.md): the news, the newest of a channel, the
 * photos. Days and minutes are those of Kashi's own clock. This only knows whose turn it is; DailyBox brings it on.
 */
class Daily(stored: String?, private val save: (String) -> Unit) {
    /** [how] its last turn ended, the moment [at] it did, and [why] it came to nothing: read by phones of both languages. */
    data class Went(val at: Long, val how: String, val why: Words? = null)

    /**
     * [minute] of the day, on these [days] (1 Monday to 7 Sunday; none: each). [from] this moment on, in minutes since 1970, and only
     * while it is [on]. [day]: the last one it had its turn on.
     */
    data class Program(val id: String, val minute: Int, val days: Set<Int>, val kind: String, val value: String, val label: String,
                       val on: Boolean, val from: Long, val day: Long = 0, val went: Went? = null) {
        val time: String get() = "%02d:%02d".format(java.util.Locale.ROOT, minute / 60, minute % 60)
        /** The first of January 1970 was a Thursday. */
        fun isOn(day: Long) = days.isEmpty() || (Math.floorMod(day + 3, 7L).toInt() + 1) in days
    }

    /** Another number with every change, after a restart too. */
    @Volatile var n = System.currentTimeMillis(); private set
    /** Another one only when a phone changed the list: what became of a programme makes no phone's list an old one. */
    @Volatile var edits = System.currentTimeMillis(); private set
    private var list: List<Program> = read(stored)
    /** Why one whose hour has come is not on the TV yet: what is said of it when that lasts too long. */
    private val holds = HashMap<String, Went>()
    /** The moment it was last asked at. */
    private var last = 0L

    /**
     * Replaces them all; false, and nothing changes, when one is none, or when they were made of the list of other [edits] ([of]) than those
     * of now. [ms]: this moment, as [day] and [minute] are.
     */
    @Synchronized fun put(a: JSONArray?, day: Long, minute: Int, ms: Long, of: Long? = null): Boolean {
        if (a == null || a.length() > MAX || of != null && of != edits) return false
        follow(day, minute, ms)
        val now = day * DAY + minute
        val next = (0 until a.length()).mapNotNull { i ->
            val o = a.optJSONObject(i) ?: return false
            val at = Reminders.minuteOf(o.optString("time")) ?: return false
            val days = daysOf(o.optJSONArray("days")) ?: return false
            val kind = o.optString("kind"); val value = if (kind == PHOTOS || kind == SLEEP) "" else o.optString("value").trim()
            val label = o.optString("label").trim().take(60)
            if (label.isEmpty() || !good(kind, value)) return false
            val id = o.optString("id"); val on = o.optBoolean("on", true)
            val old = find(id)
            when {
                // one for this very minute comes now, even when that ends on the way here
                old == null -> if (id.isEmpty()) Program("${System.nanoTime()}$i", at, days, kind, value, label, on, now - 1) else null     // another phone took it away
                old.minute == at && old.days == days && (old.on || !on) -> old.copy(kind = kind, value = value, label = label, on = on)
                else -> old.copy(minute = at, days = days, kind = kind, value = value, label = label, on = on, from = now - 1, day = 0)
            }?.let { if (old != null && (old.kind != kind || old.value != value)) it.copy(went = null) else it }
        }.distinctBy { it.id }
        if (next != list) { edits++; list = next; holds.keys.retainAll(next.map { it.id }.toSet()); write() }
        return true
    }

    /** The one that is to be on the TV now, for [LATE] minutes from its hour on, until it [went]. Of two, the one whose hour came last. */
    @Synchronized fun due(day: Long, minute: Int, ms: Long): Program? {
        follow(day, minute, ms)
        val now = day * DAY + minute
        return list.mapNotNull { p -> turn(p, now)?.let { p to it * DAY + p.minute } }.maxByOrNull { it.second }?.first
    }

    /** How many minutes ago its hour came; null: it has had its turn, or it is not there yet. */
    @Synchronized fun since(id: String, day: Long, minute: Int): Long? = find(id)?.let { p -> turn(p, day * DAY + minute)?.let { (day - it) * DAY + minute - p.minute } }

    /** Its hour is there, and something keeps it from the TV. */
    @Synchronized fun holds(id: String, how: String, why: Words? = null) { holds[id] = Went(0, how, why) }

    /** That was its turn, or a phone's wish at another hour, which takes none. What was to come before it comes no more. */
    @Synchronized fun went(id: String, how: String, why: Words?, day: Long, minute: Int, ms: Long) {
        val now = day * DAY + minute
        val at = find(id)?.let { p -> turn(p, now)?.let { it * DAY + p.minute } }
        list = list.map { p ->
            val d = turn(p, now)
            if (p.id == id) p.copy(day = d ?: p.day, went = Went(ms, how, why))
            else if (at != null && d != null && d * DAY + p.minute <= at) p.copy(day = d, went = Went(ms, STAYED))
            else p
        }
        holds.remove(id); write()
    }

    @Synchronized fun find(id: String): Program? = list.firstOrNull { it.id == id }

    @Synchronized fun json(day: Long, minute: Int, ms: Long): JSONArray {
        follow(day, minute, ms)
        return JSONArray(list.sortedBy { it.minute }.map { p ->
            JSONObject().put("id", p.id).put("time", p.time).put("days", JSONArray(p.days.sorted())).put("kind", p.kind).put("value", p.value).put("label", p.label).put("on", p.on)
                .put("went", p.went?.let { JSONObject().put("at", it.at).put("how", it.how).put("why", it.why?.toString() ?: "") } ?: JSONObject.NULL)
        })
    }

    /** The last day its hour has come on, if it has not had that turn. */
    private fun turn(p: Program, now: Long): Long? {
        if (!p.on) return null
        val first = Math.floorDiv(now - p.minute, DAY)
        val d = (first downTo first - 6).firstOrNull { p.isOn(it) } ?: return null
        // it cannot have come more than a day from now: the clock was wrong then
        return d.takeIf { it * DAY + p.minute >= p.from && (p.day < it || p.day > it + 1) }
    }

    /** Before anything that goes by the time: the clock may have been put back, as with the reminders. And whoever waited too long has had its turn. */
    private fun follow(day: Long, minute: Int, ms: Long) {
        val now = day * DAY + minute
        val back = maxOf(0L, last - now)
        val days = if (back > DAY / 2) last / DAY - day else 0L
        last = now
        val next = list.map { it.copy(from = minOf(it.from - back, now), day = it.day - days) }.map { p ->
            val d = turn(p, now) ?: return@map p
            val since = now - (d * DAY + p.minute)
            if (since <= LATE) p else (holds.remove(p.id) ?: Went(0, OFF)).let { p.copy(day = d, went = it.copy(at = ms - since * 60_000)) }
        }
        if (next != list) { list = next; write() }
    }

    private fun write() {
        n++
        save(JSONArray(list.map { p ->
            JSONObject().put("id", p.id).put("minute", p.minute).put("days", JSONArray(p.days.sorted())).put("kind", p.kind).put("value", p.value).put("label", p.label).put("on", p.on)
                .put("from", p.from).put("day", p.day).apply { p.went?.let { put("at", it.at).put("how", it.how); it.why?.let { w -> put("why", w.fa).put("whyEn", w.en) } } }
        }).toString())
    }

    companion object {
        const val MAX = 12
        /** Minutes after its hour. */
        const val LATE = 30L
        private const val DAY = 1440L

        const val LIVE = "live"; const val TUBE = "tube"; const val VIDEO = "video"; const val FILM = "film"; const val LINK = "link"; const val APP = "app"; const val PHOTOS = "photos"
        /** Nothing comes: the TV goes to sleep. */
        const val SLEEP = "sleep"
        /** These come from the internet. */
        val ONLINE = setOf(LIVE, TUBE, VIDEO, LINK)

        const val PLAYED = "played"; const val NO = "no"; const val STAYED = "stayed"; const val ASLEEP = "asleep"; const val OFF = "off"; const val FAILED = "failed"

        fun good(kind: String, value: String): Boolean = value.length <= 2048 && when (kind) {
            LIVE, FILM -> value.isNotEmpty()
            TUBE -> TubeTalk.isChannel(value)
            VIDEO -> TubeTalk.isVideo(value)
            LINK -> Links.allowed(value)
            APP -> Api.APP.matches(value)
            PHOTOS, SLEEP -> value.isEmpty()
            else -> false
        }

        /** Null: these are no days. All seven are each day. */
        fun daysOf(a: JSONArray?): Set<Int>? {
            if (a == null) return emptySet()
            if (a.length() > 7) return null
            val days = (0 until a.length()).map { i -> a.optInt(i).takeIf { it in 1..7 } ?: return null }.toSet()
            return if (days.size == 7) emptySet() else days
        }

        private fun read(s: String?): List<Program> = try {
            val a = JSONArray(s ?: "[]")
            (0 until a.length()).map { a.getJSONObject(it) }.map { o ->
                Program(o.getString("id"), o.getInt("minute"), daysOf(o.optJSONArray("days")).orEmpty(), o.getString("kind"), o.getString("value"), o.getString("label"), o.getBoolean("on"),
                    // one of before v0.22 was said in one language only
                    o.getLong("from"), o.optLong("day"), if (o.has("how")) Went(o.optLong("at"), o.getString("how"), o.optString("why").ifEmpty { null }?.let { Words(it, o.optString("whyEn", it)) }) else null)
            }
        } catch (e: Exception) { emptyList() }
    }
}

/**
 * One of them began by itself, and maybe nobody is there: the room is empty, or the TV is switched off beside a box that is
 * not. After [after] ms with no sign of anybody it is asked, once.
 */
class Alone(private val after: Long = 3 * 3_600_000L) {
    private var since: Long? = null
    private var volume = 0
    @Synchronized fun began(now: Long, volume: Int) { since = now; this.volume = volume }
    /** One more came after another by itself: it counts from the first of them. */
    @Synchronized fun wentOn(now: Long, volume: Int) { if (since == null) began(now, volume) }
    /** Somebody pressed something, on the TV or on a phone. */
    @Synchronized fun somebody() { since = null }
    /** What plays came by itself, and nobody has been seen since: the next one may take its place. */
    val unseen: Boolean @Synchronized get() = since != null
    /** Looked at every few seconds. [plays]: it is still on. [touched]: when Kashi's own screen last had a key. */
    @Synchronized fun asks(now: Long, volume: Int, touched: Long, plays: () -> Boolean): Boolean {
        val s = since ?: return false
        if (volume != this.volume || touched > s) { since = null; return false }
        if (now - s < after) return false
        since = null
        return plays()
    }
}

/**
 * The question on the TV for one of them. [over]: it came over another app. [plays]: something did, so without an answer it goes;
 * else it begins. [again]: it is no programme but what was on when the box went off ([Last]); [plays] then says that this was long ago.
 */
data class Asking(val p: Daily.Program, val over: Boolean, val plays: Boolean, val step: Step = Step.ASKS, val why: String = "", val again: Boolean = false) {
    /** STILL: it has been on for hours, and nobody was seen. */
    enum class Step { ASKS, OPENS, FAILED, STILL }
}
