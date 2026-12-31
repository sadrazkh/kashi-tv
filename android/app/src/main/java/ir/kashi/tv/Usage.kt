package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.TreeMap
import java.util.concurrent.ConcurrentHashMap

/**
 * How much internet the box has used, day by day (docs/api.md): by what was on the TV just then, and how much of it by the VPN. Counted is what
 * passed the box's own Wi-Fi or cable, so nothing twice where the VPN wraps it once more. Of what was watched nothing is kept, only the app.
 * [dir]: two small files, the days that are over and the one that goes on. Every start of the box is another [boot], and its counters begin anew.
 */
class Usage(private val dir: File, private val boot: String, private val built: Long, private val now: () -> Long, private val zone: () -> ZoneId, private val elapsed: () -> Long) {
    /** Bytes: past the VPN, and by it. */
    private class Sum(var direct: Long = 0, var vpn: Long = 0) {
        val all get() = direct + vpn
        fun add(o: Sum) { direct += o.direct; vpn += o.vpn }
    }

    private val days = TreeMap<LocalDate, HashMap<String, Sum>>()
    /** What came before the box knew what day it is. */
    private val before = HashMap<String, Sum>()
    /** Where each line's counter stood at the last look; empty: nothing is known of this start of the box yet. */
    private val stood = HashMap<String, Long>()
    /** The box was started anew since the last look: all that its counters hold is news. */
    private var fresh = false
    private var tunnel = 0L
    private var looked = 0L
    private var kept = elapsed()
    private var changed = false
    /** What the phones at home were given, or gave, since it was last written. */
    private var homely = 0L
    /** What had come in and not yet out of the VPN at the last looks, and was taken for gone past it: from whom, to whom, how much; and of which day. */
    private val held = LinkedHashMap<Pair<String, String>, Long>()
    private var heldOn: LocalDate? = null
    /** The day of the small file. */
    private var open: LocalDate? = null
    /** Of this day so far, as it was at the last look. */
    @Volatile var sofar = 0L
        private set

    init {
        dir.mkdirs()
        lines(PAST)?.forEach(::day)
        val last = lines(TODAY)
        val at = runCatching { JSONObject(last!!.first()) }.getOrNull()
        // the very first look there ever is does not know since when the box is on
        if (at?.optString("boot") == boot) at.optJSONObject("at")?.let { o -> for (k in o.keys()) stood[k] = o.getLong(k) } else fresh = at != null
        last?.drop(1)?.forEach { day(it)?.let { d -> open = d } }
        sofar = ofToday()
    }

    private fun lines(name: String): List<String>? = runCatching { File(dir, name).takeIf { it.isFile }?.readLines() }.getOrNull()

    /** "2026-12-30 live=12,340 films=5,0" */
    private fun day(line: String): LocalDate? = runCatching {
        val words = line.split(' ')
        val sums = words.drop(1).filter { '=' in it }.associate { w -> w.substringBefore('=') to w.substringAfter('=').split(',').let { Sum(it[0].toLong(), it[1].toLong()) } }
        LocalDate.parse(words[0]).also { days[it] = HashMap(sums) }
    }.getOrNull()
    private fun line(d: LocalDate): String = (listOf("$d") + days[d].orEmpty().map { (who, s) -> "$who=${s.direct},${s.vpn}" }).joinToString(" ")

    // ---- told by those who know it themselves, who wait for nobody here

    /**
     * Bytes told since the last look. The lines were read a little before it, and what is sent stands in the box's own buffers first: what was told
     * just now and is on no line yet is on one at the next look, and was no news then. What was told earlier than that passed by another way.
     */
    private inner class Told {
        private var sum = 0L
        private var late = 0L
        /** Of the moment that began [at], and of the one before it. */
        private var just = 0L
        private var before = 0L
        private var at = 0L

        @Synchronized fun add(bytes: Long) { turn(); just += bytes; sum += bytes }
        private fun turn() { val e = elapsed(); if (e - at >= MOMENT) { before = if (e - at < 2 * MOMENT) just else 0; just = 0; at = e } }
        /** How much of [left] was this. */
        @Synchronized fun of(left: Long): Long {
            turn()
            val old = minOf(left, whole(late)); val new = minOf(left - old, whole(sum))
            late = (sum - new).coerceIn(0, just + before); sum = 0; just = 0; before = 0
            return old + new
        }
    }

    private val athome = Told()
    private val taken = ConcurrentHashMap<Pair<String, Boolean>, Told>()
    /** Between a phone and the box, in their own home: that is no internet. */
    fun home(bytes: Long) = athome.add(bytes)
    /** Kashi brought this itself, whatever is on the TV meanwhile. */
    fun took(who: String, bytes: Long, vpn: Boolean) = taken.getOrPut(who to vpn, ::Told).add(bytes)

    // ---- counted

    /**
     * Asked every few seconds. [real]: what has passed each of the box's own lines since its start, both ways. [tun]: what the other apps sent by the
     * VPN and got back; null: it is not up. [door]: the live TV, or Kashi Film where that is on, goes by the VPN too. [who]: what is on, asked for only where there is something to give to it.
     */
    fun look(real: Map<String, Long>, tun: Long?, door: Boolean, who: () -> String) {
        if (count(real, tun, door, who)) keep()
    }

    @Synchronized private fun count(real: Map<String, Long>, tun: Long?, door: Boolean, who: () -> String): Boolean {
        val e = elapsed(); val slept = e - looked > SLEPT; looked = e
        val known = fresh || stood.isNotEmpty()
        var left = 0L
        for ((line, n) in real) { val was = stood.put(line, n); left += if (was == null) (if (known) n else 0L) else if (n >= was) n - was else n }
        if (real.isNotEmpty()) fresh = false
        val inside = if (tun == null) 0L else if (tun >= tunnel) tun - tunnel else tun
        if (tun != null) tunnel = tun

        athome.of(left).let { left -= it; homely += it }
        for ((k, told) in taken) { val n = told.of(left); add(k.first, n, k.second); left -= n }

        val by = minOf(left, inside + inside / 10)              // the VPN's own wrapping belongs to it
        val past = left - by
        // more came out of the VPN than went in: it was holding that at the last look
        if (tun == null || heldOn != today()) held.clear() else givenOn(whole(inside) - left)
        when (val on = if (left < LITTLE || slept) REST else who()) {
            // these two go by the VPN's own door, and not with the other apps
            LIVE, FilmApp.PKG -> { add(REST, by, true); add(on, past, door) }
            // a film from an address goes straight, past the VPN, as nearly all of Kashi's own
            FILMS, REST -> { add(REST, by, true); add(on, past, false); if (tun != null) hold(on, REST, past) }
            // where most of it did not go by the VPN, this app was told to go past it
            else -> { add(on, by, true); (if (past > by) on else REST).let { add(it, past, false); if (tun != null) hold(it, on, past) } }
        }
        sofar = ofToday()
        // were Kashi to end now, all since the last writing would be taken for internet
        return e - kept >= (if (homely > MUCH) KEEP / 5 else KEEP) || (known && open == null)
    }
    private fun ofToday() = today()?.let { days[it] }?.values?.sumOf { it.all } ?: 0L

    /** A download is up to a few MB further on the box's own line than out of the VPN. Whether it was that, or went past it, the next looks tell. */
    private fun hold(from: String, to: String, bytes: Long) {
        if (bytes < LITTLE) return
        heldOn = today(); held.merge(nameOf(from) to nameOf(to), bytes) { a, b -> a + b }; held.replaceAll { _, n -> minOf(n, HELD) }
    }
    private fun givenOn(late: Long) {
        var n = late; val day = days[heldOn ?: return] ?: return
        for (k in held.keys.toList()) {
            val was = day[k.first] ?: continue; val some = minOf(n, held.getValue(k), was.direct); if (some <= 0) continue
            was.direct -= some; if (was.all == 0L) day.remove(k.first); add(k.second, some, true); n -= some
            if (some == held[k]) held.remove(k) else held[k] = held.getValue(k) - some
        }
    }

    /** With the heads of its packets. */
    private fun whole(bytes: Long) = bytes + bytes / 25

    private fun add(who: String, bytes: Long, vpn: Boolean) {
        if (bytes <= 0) return
        val s = into().getOrPut(nameOf(who), ::Sum)
        if (vpn) s.vpn += bytes else s.direct += bytes
        changed = true
    }

    private fun nameOf(who: String) = who.takeIf { NAME.matches(it) } ?: REST

    /** Null: the box does not know it yet. Many wake with a wrong time. */
    private fun today(): LocalDate? = now().takeIf { it >= built }?.let { Instant.ofEpochMilli(it).atZone(zone()).toLocalDate() }

    private fun into(): HashMap<String, Sum> {
        val d = days.getOrPut(today() ?: return before, ::HashMap)
        for ((who, s) in before) d.getOrPut(who, ::Sum).add(s)
        before.clear()
        return d
    }

    // ---- kept

    /** Onto the storage: every few minutes, and when the box is about to end. A power cut takes what came since. */
    fun keep() = synchronized(PAST) {
        for ((name, text) in pages()) runCatching {
            val part = File(dir, "$name.new")
            FileOutputStream(part).use { it.write(text.toByteArray()); it.fd.sync() }
            part.renameTo(File(dir, name))
        }
    }

    /** What is to be written: nobody who asks or tells something waits for a slow flash. */
    @Synchronized private fun pages(): List<Pair<String, String>> {
        kept = elapsed()
        val day = today() ?: return emptyList()
        if (!changed && homely < LITTLE && open != null) return emptyList()
        into()
        changed = false; homely = 0
        val past = if (day == open) emptyList() else {
            while (days.size > DAYS) days.remove(days.firstKey())
            days.values.forEach(::few)
            listOf(PAST to days.keys.filter { it != day }.joinToString("\n", transform = ::line))
        }
        open = day
        return past + (TODAY to JSONObject().put("boot", boot).put("at", JSONObject(stood.toMap())).toString() + "\n" + line(day))
    }

    /** The smallest of a day are not worth a name of their own. */
    private fun few(d: HashMap<String, Sum>) {
        for (k in d.keys.filter { it != REST }.sortedByDescending { d.getValue(it).all }.drop(APPS)) d.getOrPut(REST, ::Sum).add(d.remove(k)!!)
    }

    // ---- for the phones

    /** Something was counted once: there is something to tell before the first look, too. */
    val any get() = synchronized(this) { days.values.any { it.isNotEmpty() } }

    /** [name]: what an app is called, by its package. */
    @Synchronized fun json(name: (String) -> String): JSONObject {
        val day = today() ?: return JSONObject().put("today", "").put("days", JSONArray()).put("sums", JSONObject())
        fun last(n: Int) = days.subMap(day.minusDays(n - 1L), true, day, true)
        fun sums(n: Int): JSONArray {
            val all = HashMap<String, Sum>()
            for (d in last(n).values) for ((who, s) in d) all.getOrPut(who, ::Sum).add(s)
            return JSONArray(all.entries.sortedByDescending { if (it.key == REST) -1L else it.value.all }.map { (who, s) ->
                JSONObject().put("id", who).put("name", if (who in OURS) "" else name(who)).put("direct", s.direct).put("vpn", s.vpn)
            })
        }
        return JSONObject().put("today", "$day")
            .put("days", JSONArray(last(SPANS.last()).filterValues { it.isNotEmpty() }.map { (d, all) -> JSONArray(listOf("$d", all.values.sumOf { it.direct }, all.values.sumOf { it.vpn })) }))
            .put("sums", JSONObject().apply { for (n in SPANS) put("$n", sums(n)) })
    }

    companion object {
        const val LIVE = "live"
        const val FILMS = "films"
        /** Nothing that was on: the box itself, and what an app does behind another. */
        const val REST = "rest"
        private val OURS = setOf(LIVE, FILMS, REST)
        /** The days a phone shows together: today, a week, a month, a year. */
        val SPANS = listOf(1, 7, 30, 365)
        private const val PAST = "days"
        private const val TODAY = "today"
        private const val DAYS = 400
        private const val APPS = 20
        const val KEEP = 5 * 60_000L
        private const val MUCH = 64L shl 20
        /** More than this the VPN does not hold of one app. */
        private const val HELD = 16L shl 20
        /** Longer than any two looks are apart: the box was asleep, or Kashi not there, and nobody knows what was on. */
        private const val SLEPT = 60_000L
        private const val MOMENT = 2_000L
        /** For less than this in a few seconds nobody looks what is on. */
        const val LITTLE = 64 * 1024L
        private val NAME = Regex("[A-Za-z0-9_.]{1,120}")
    }
}
