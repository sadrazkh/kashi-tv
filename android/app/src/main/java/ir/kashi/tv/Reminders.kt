package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject

/** Every day at its time, a sentence over the whole TV until «دیدم» is pressed: a medicine, mostly. */
class Reminders(stored: String?, private val save: (String) -> Unit) {
    /** [minute] of the day; the [day] it was last shown; when it was [seen] that day, 0 while it was not. */
    data class Reminder(val id: String, val text: String, val minute: Int, val day: Long = 0, val seen: Long = 0)

    private var list: List<Reminder> = read(stored)

    /** Replaces them all; false, and nothing changes, when one is not a reminder. */
    @Synchronized fun put(a: JSONArray?, day: Long, minute: Int): Boolean {
        if (a == null || a.length() > MAX) return false
        val next = (0 until a.length()).map { i ->
            val o = a.optJSONObject(i) ?: return false
            val at = minuteOf(o.optString("time")) ?: return false
            val text = o.optString("text").trim().take(120).ifEmpty { return false }
            val old = list.firstOrNull { it.id == o.optString("id") && it.minute == at }
            // one made at ten for nine o'clock is for tomorrow
            old?.copy(text = text) ?: Reminder("${System.nanoTime()}$i", text, at, if (at <= minute) day else 0)
        }
        list = next; write()
        return true
    }

    /** The one to show now, counted as shown. A box that was off at the time still shows it for [LATE] minutes. */
    @Synchronized fun due(day: Long, minute: Int): Reminder? {
        val r = list.filter { it.day < day && minute - it.minute in 0..LATE }.minByOrNull { it.minute } ?: return null
        change(r.id) { it.copy(day = day, seen = 0) }
        return r
    }

    @Synchronized fun seen(id: String, at: Long) = change(id) { it.copy(seen = at) }

    @Synchronized fun json(day: Long): JSONArray = JSONArray(list.sortedBy { it.minute }.map {
        JSONObject().put("id", it.id).put("text", it.text).put("time", "%02d:%02d".format(java.util.Locale.ROOT, it.minute / 60, it.minute % 60))
            .put("shown", it.day == day).put("seen", if (it.day == day) it.seen else 0L)
    })

    private fun change(id: String, f: (Reminder) -> Reminder) { list = list.map { if (it.id == id) f(it) else it }; write() }
    private fun write() = save(JSONArray(list.map {
        JSONObject().put("id", it.id).put("text", it.text).put("minute", it.minute).put("day", it.day).put("seen", it.seen)
    }).toString())

    companion object {
        const val MAX = 12
        const val LATE = 120

        fun minuteOf(time: String): Int? = Regex("([01]\\d|2[0-3]):([0-5]\\d)").matchEntire(time)?.destructured?.let { (h, m) -> h.toInt() * 60 + m.toInt() }

        private fun read(s: String?): List<Reminder> = try {
            val a = JSONArray(s ?: "[]")
            (0 until a.length()).map { a.getJSONObject(it) }.map { Reminder(it.getString("id"), it.getString("text"), it.getInt("minute"), it.getLong("day"), it.getLong("seen")) }
        } catch (e: Exception) { emptyList() }
    }
}
