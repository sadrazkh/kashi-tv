package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject

/** At its time, every day or once, a sentence over the whole TV until «دیدم» is pressed: a medicine, mostly. Days and minutes are those of Kashi's own clock. */
class Reminders(stored: String?, private val save: (String) -> Unit) {
    /**
     * [minute] of the day, [from] this moment on (in minutes since 1970). [day]: the last one it had its turn on.
     * [shown]: the day it was last on the TV, by its turn or because a phone asked, and when it was [seen] then, 0 while it was not.
     * [tell]: the family is told when nobody has seen it; [told]: the last day that was so.
     */
    data class Reminder(val id: String, val text: String, val minute: Int, val once: Boolean = false, val from: Long = 0,
                        val day: Long = 0, val shown: Long = 0, val seen: Long = 0, val tell: Boolean = false, val told: Long = 0)

    private var list: List<Reminder> = read(stored)
    /** The moment it was last asked at. */
    private var last = 0L

    /** Replaces them all; false, and nothing changes, when one is not a reminder. */
    @Synchronized fun put(a: JSONArray?, day: Long, minute: Int): Boolean {
        if (a == null || a.length() > MAX) return false
        follow(day, minute)
        val next = (0 until a.length()).mapNotNull { i ->
            val o = a.optJSONObject(i) ?: return false
            val at = minuteOf(o.optString("time")) ?: return false
            val text = o.optString("text").trim().take(120).ifEmpty { return false }
            val id = o.optString("id"); val once = o.optBoolean("once")
            val old = list.firstOrNull { it.id == id }
            when {
                old != null && old.minute == at && old.once == once -> old.copy(text = text, tell = if (o.has("tell")) o.optBoolean("tell") else old.tell)
                // still on this phone's list, and gone since: its one time is over, or another phone took it away
                old == null && id.isNotEmpty() -> null
                // one made at ten for nine o'clock is for tomorrow; one for this minute comes now, even when that ends on the way here
                else -> Reminder("${System.nanoTime()}$i", text, at, once, day * DAY + minute - 1, tell = o.optBoolean("tell"))
            }
        }
        list = next; write()
        return true
    }

    /** The one to show now. A box that was off at the time still shows it for [LATE] minutes. It stays due until it is [shown]. */
    @Synchronized fun due(day: Long, minute: Int): Reminder? {
        follow(day, minute)
        return list.filter { turn(it, day, minute, LATE) != null }.maxByOrNull { Math.floorMod(minute - it.minute, DAY.toInt()) }
    }

    /**
     * It is on the TV. That is its turn when its time came at most [late] minutes ago: one shown because a phone asked does not lose
     * the turn still to come. A «دیدم» from before [since] was for another time.
     */
    @Synchronized fun shown(id: String, day: Long, minute: Int, since: Long, late: Int = LATE) =
        change(id) { it.copy(day = turn(it, day, minute, late) ?: it.day, shown = day, seen = if (it.seen >= since) it.seen else 0) }

    @Synchronized fun seen(id: String, day: Long, at: Long) = change(id) { it.copy(shown = day, seen = at) }

    /** Those the family is to hear of, each once: their time came half an hour ago, and since then nobody pressed «دیدم». [ms]: this moment, as [seen] has it. */
    @Synchronized fun missed(day: Long, minute: Int, ms: Long): List<Reminder> {
        follow(day, minute)
        val all = list.filter { r ->
            val d = if (minute >= r.minute) day else day - 1; val at = d * DAY + r.minute; val since = day * DAY + minute - at
            r.tell && r.told < d && at >= r.from && since in MISSED..HALF_DAY && r.seen < ms - (since + 1) * 60_000
        }
        for (r in all) { val d = if (minute >= r.minute) day else day - 1; change(r.id) { it.copy(told = d) } }
        return all
    }

    @Synchronized fun find(id: String): Reminder? = list.firstOrNull { it.id == id }

    @Synchronized fun json(day: Long, minute: Int): JSONArray {
        follow(day, minute)
        return JSONArray(list.sortedBy { it.minute }.map {
            JSONObject().put("id", it.id).put("text", it.text).put("time", "%02d:%02d".format(java.util.Locale.ROOT, it.minute / 60, it.minute % 60)).put("once", it.once).put("tell", it.tell)
                .put("shown", it.shown == day).put("seen", if (it.shown == day) it.seen else 0L)
        })
    }

    /** The day whose turn it is, when its time came at most [late] minutes ago and it has not had it. */
    private fun turn(r: Reminder, day: Long, minute: Int, late: Int): Long? {
        val d = if (minute >= r.minute) day else day - 1
        val at = d * DAY + r.minute
        // it cannot have come more than a day from now: the clock was wrong then
        return d.takeIf { at >= r.from && day * DAY + minute - at <= late && (r.day < d || r.day > d + 1) }
    }

    /**
     * Before anything that goes by the time: the clock may have been put back, and what came today came today by the new date too.
     * Only where midnight is some hours off again, its day keeps what it had. And what came its one time goes with that day.
     */
    private fun follow(day: Long, minute: Int) {
        val now = day * DAY + minute
        val back = maxOf(0L, last - now)
        val days = if (back > DAY / 2) last / DAY - day else 0L
        last = now
        val next = list.map { it.copy(from = minOf(it.from - back, now), day = it.day - days, shown = it.shown - days, told = it.told - days) }
            .filterNot { it.once && it.day > 0 && it.shown < day }
        if (next != list) { list = next; write() }
    }

    private fun change(id: String, f: (Reminder) -> Reminder) { list = list.map { if (it.id == id) f(it) else it }; write() }
    private fun write() = save(JSONArray(list.map {
        JSONObject().put("id", it.id).put("text", it.text).put("minute", it.minute).put("once", it.once).put("from", it.from)
            .put("day", it.day).put("shown", it.shown).put("seen", it.seen).put("tell", it.tell).put("told", it.told)
    }).toString())

    companion object {
        const val MAX = 12
        const val LATE = 120
        /** Minutes after its time; and those after which it is no news any more. */
        const val MISSED = 30L
        private const val HALF_DAY = 720L
        private const val DAY = 1440L

        fun minuteOf(time: String): Int? = Regex("([01]\\d|2[0-3]):([0-5]\\d)").matchEntire(time)?.destructured?.let { (h, m) -> h.toInt() * 60 + m.toInt() }

        private fun read(s: String?): List<Reminder> = try {
            val a = JSONArray(s ?: "[]")
            (0 until a.length()).map { a.getJSONObject(it) }.map {
                val day = it.getLong("day"); val seen = it.getLong("seen")
                // before 0.4 [day] was also today's for one made for tomorrow: only a «دیدم» tells that it was on the TV
                Reminder(it.getString("id"), it.getString("text"), it.getInt("minute"), it.optBoolean("once"), it.optLong("from"), day,
                    it.optLong("shown", if (seen > 0) day else 0), seen, it.optBoolean("tell"), it.optLong("told"))
            }
        } catch (e: Exception) { emptyList() }
    }
}
