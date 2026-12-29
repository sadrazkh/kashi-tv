package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

/**
 * What happened to the box while nobody of the family was near it (docs/api.md), and what of that is still to be told. A box whose power goes
 * cannot write it down: it leaves a [sign] of life about once a minute, and its next start looks when the last one was. Every start is another
 * [boot], and [elapsed] the ms since it. Many boxes wake with a wrong time: until [now] is right, what happens is held by [elapsed] alone.
 */
class News(stored: String?, private val save: (String) -> Unit, sign: String?, private val mark: (String) -> Unit, private val boot: String, private val built: Long,
           private val now: () -> Long, private val elapsed: () -> Long) {
    /** [from] and [to]: ms of the start [boot]. [at] and [ms]: what came of them once the time was right. No [to]: it is still so. */
    private class Item(val id: Long, val what: String, val by: String, var boot: String, var from: Long?, var to: Long?, var at: Long?, var ms: Long?, var said: Boolean)

    private val list = ArrayList<Item>()
    private var next = 1L
    private var changed = false
    /** Another number with each news, and with each that is over. */
    @Volatile var n = 0L
        private set

    /** When the box was started, by [now]; and when that was last found to be another time. A clock put right moves it. */
    private var start = now() - elapsed()
    @Volatile var moved = elapsed()
        private set
    /** The time is one to go by. */
    @Volatile var right = false
        private set
    /** And it has stayed the same for a while: one that a box had saved before it lost its power looks right too, until the internet is back. */
    val steady get() = right && elapsed() - moved >= 30_000

    /** Who ends this start of the box, [OFF] or [RESTART]; empty: nobody, as far as is known. */
    @Volatile var leaving = ""
        private set
    private var who = ""
    private var left = 0L

    /** The time of the last sign from before this process; 0: it was not a right one. */
    private var before = 0L
    private var signed: Long? = null
    private var looked = 0L
    private var noNet: Long? = null
    private var noVpn: Long? = null

    init {
        runCatching {
            val o = JSONObject(stored ?: "{}"); val a = o.optJSONArray("news") ?: JSONArray()
            n = o.optLong("n"); next = o.optLong("next", 1)
            for (i in 0 until a.length()) a.getJSONObject(i).let {
                fun ms(k: String) = if (it.has(k)) it.getLong(k) else null
                list += Item(it.getLong("id"), it.getString("what"), it.optString("by"), it.optString("boot"), ms("from"), ms("to"), ms("at"), ms("ms"), it.optBoolean("said"))
            }
        }
        val last = runCatching { JSONObject(sign ?: "{}") }.getOrDefault(JSONObject())
        before = last.optLong("now")
        if (last.optString("boot") == boot) { leaving = last.optString("end"); who = last.optString("by"); left = last.optLong("left") }       // Kashi was updated, no more
        else past(last)
    }

    /** The box was started anew: how the start before this one ended, and what was still going on then. [last]: its last sign; empty: there was none, as Kashi is new here. */
    private fun past(last: JSONObject) {
        changed = true
        for (i in list.filter { it.boot != boot }) {
            val from = i.from; val end = last.optLong("el", -1).takeIf { last.optString("boot") == i.boot }
            if (i.at == null) drop(i)                                           // that start never had the time: nobody can say any more when it was
            else if (i.to == null && i.what == NET) { if (from == null || end == null) drop(i) else { i.to = end; i.ms = maxOf(0L, end - from); touch() } }
            else if (i.to == null) { i.boot = boot; i.from = null }             // the VPN is still not up, and the storage still full
            else if (i.ms == null) { if (before == 0L) { i.boot = boot; i.to = 0L } else drop(i) }           // off and on again before the time was known: one long gap
        }
        if (before == 0L || list.any { it.boot == boot && it.what in GAPS }) return
        val end = last.optString("end")
        // the screen was off and the box asleep: somebody had switched it off, whenever it was that the power went
        val what = if (end == RESTART) RESTART else if (end == OFF || last.optBoolean("rest")) OFF else DARK
        add(Item(next++, what, if (what == RESTART) last.optString("by") else "", boot, null, 0L, before, null, false))
    }

    private fun touch() { changed = true; n++ }
    private fun drop(i: Item) { list -= i; touch() }
    private fun add(i: Item) {
        list += i; touch()
        while (list.size > MAX) list.removeAt(list.indexOfFirst { it.to != null }.coerceAtLeast(0))
    }
    private fun begin(what: String, from: Long) { if (list.none { it.what == what && it.to == null }) add(Item(next++, what, "", boot, from, null, null, null, false)) }
    private fun over(what: String, to: Long) { list.firstOrNull { it.what == what && it.to == null }?.let { it.to = maxOf(to, it.from ?: 0L); touch() } }

    /**
     * Asked every few seconds. [net]: there is internet; null: not known yet. [vpn]: it is up; null: it is not to be. [free]: bytes of the storage.
     * [rest]: the box may be asleep ([Rest]). [slept]: it was, since the last look, and nothing that takes its time was seen meanwhile.
     */
    @Synchronized fun look(net: Boolean?, vpn: Boolean?, free: Long, rest: Boolean, slept: Boolean) {
        val e = elapsed()
        if (slept) { noNet = null; noVpn = null; over(NET, looked) }
        if (net == true) over(NET, e)
        val offline = if (net != false || rest) null else noNet ?: e
        noNet = offline; if (offline != null && e - offline >= NET_MS) begin(NET, offline)
        if (vpn != false) over(VPN, e)
        val alone = if (vpn != false || net != true || rest) null else noVpn ?: e           // with no internet it cannot be up
        noVpn = alone; if (alone != null && e - alone >= VPN_MS) begin(VPN, alone)
        if (free < LITTLE) begin(FULL, e) else if (free > ENOUGH) over(FULL, e)
        if (leaving.isNotEmpty() && e - left > LEAVES) { leaving = ""; who = "" }            // it is still here
        looked = e
        val was = right; settle()
        if (right != was || signed.let { it == null || e - it >= SIGN }) alive(rest) else flush()
    }

    /** The last sign of life is of this moment. The list goes first: a start that finds the old sign works the gap out again, and one with a new sign never would. */
    @Synchronized fun alive(rest: Boolean) {
        settle(); flush()
        val e = elapsed(); signed = e
        mark(JSONObject().put("boot", boot).put("el", e).put("now", if (right) now() else 0L).put("rest", rest).put("end", leaving).put("by", who).put("left", left).toString())
    }

    /** The box is about to end: [what] is [OFF], or [RESTART] by a phone, which stays one though Android calls it a shutdown too. */
    @Synchronized fun leave(what: String, by: String, rest: Boolean) {
        if (what != OFF || leaving != RESTART) { leaving = what; who = by; left = elapsed() }
        alive(rest)
    }

    /** Puts the times to what happened in this start, and again where the clock has been put right since. */
    private fun settle() {
        val t = now(); val e = elapsed()
        if (abs(t - e - start) > SAME) { start = t - e; moved = e }
        // one from before the last sign is a wrong one, or the sign's was
        right = t >= built && (t >= before || e >= LATE)
        if (!right) return
        for (i in list.filter { it.boot == boot }) {
            val from = i.from; val to = i.to; val at = if (from != null) start + from else i.at ?: continue
            val ms = if (to == null) null else (if (from != null) to - from else start + to - at).let { if (it in -SIGN..0L) 0L else it }
            if (!same(i.at, at) || !same(i.ms, ms)) { i.at = at; i.ms = ms; touch() }
            if (e >= LATE && !known(i)) drop(i)
        }
    }
    private fun same(a: Long?, b: Long?) = if (a == null || b == null) a == b else abs(a - b) <= SAME
    /** Neither negative nor absurd, as it is where a clock was wrong all the time. */
    private fun known(i: Item): Boolean = i.at != null && (i.to == null || i.ms?.let { it in 0..YEAR } == true)

    private fun flush() {
        if (!changed) return
        changed = false
        save(JSONObject().put("n", n).put("next", next).put("news", JSONArray(list.map {
            JSONObject().put("id", it.id).put("what", it.what).put("by", it.by).put("boot", it.boot).put("from", it.from).put("to", it.to).put("at", it.at).put("ms", it.ms).put("said", it.said)
        })).toString())
    }

    /** For the phones, the newest first. */
    @Synchronized fun json(): JSONArray = JSONArray(list.filter(::known).sortedByDescending { it.at }.map {
        JSONObject().put("id", "${it.id}").put("what", it.what).put("at", it.at).put("ms", it.ms ?: JSONObject.NULL).put("by", it.by)
    })

    /** What has begun and is told that moment, each once: [VPN] and [FULL]. */
    @Synchronized fun begun(): List<String> = unsaid { it.what == VPN || it.what == FULL }.filter { it.to == null }.map { it.what }

    /** The box was gone for so long, and mostly for this reason; empty: nobody knows it. */
    class Back(val what: String, val ms: Long)

    /** It can be reached again: what the phones are told of that, once; null: nobody missed it. [told]: they were told that it is gone, which it then was for so long. */
    @Synchronized fun back(told: Long?): Back? {
        val gone = unsaid { it.to != null && it.what != VPN && it.what != FULL }.filter { told != null || it.what == DARK || it.what == NET }
        // a modem comes back later than the box: the one gap and the other are the same to who waits
        val ms = maxOf(told ?: 0L, if (gone.isEmpty()) 0L else gone.maxOf { it.at!! + it.ms!! } - gone.minOf { it.at!! })
        return if (told == null && ms < LONG) null else Back(gone.maxByOrNull { it.ms!! }?.what ?: "", ms)
    }

    private fun unsaid(which: (Item) -> Boolean): List<Item> {
        val all = list.filter { !it.said && known(it) && which(it) }
        if (all.isNotEmpty()) { for (i in all) i.said = true; changed = true; flush() }
        return all
    }

    companion object {
        const val DARK = "dark"; const val OFF = "off"; const val RESTART = "restart"
        const val NET = "net"; const val VPN = "vpn"; const val FULL = "full"
        private val GAPS = setOf(DARK, OFF, RESTART)
        const val MAX = 50
        /** Apart by no more than this, two times are the same one. */
        private const val SAME = 30_000L
        const val SIGN = 60_000L
        private const val NET_MS = 120_000L
        private const val VPN_MS = 600_000L
        /** From here on somebody waited for it. */
        const val LONG = 600_000L
        /** A box that is still there after this long was not ended. */
        private const val LEAVES = 180_000L
        /** A clock that is not right by now does not get so by itself. */
        private const val LATE = 900_000L
        private const val LITTLE = 500_000_000L
        private const val ENOUGH = 700_000_000L
        private const val YEAR = 366 * 86_400_000L
    }
}

/**
 * Whether the box may be asleep: many are, soon after the screen went off, and their network with them; others run on as if nothing was. It is taken
 * for asleep until it ran on for five minutes. One that is seen to sleep later than that [sleeps] from then on, until it runs through hours of a dark screen.
 */
class Rest(private var sleeps: Boolean, private val save: (Boolean) -> Unit) {
    private class Look(val elapsed: Long, val awake: Long, val off: Boolean, val rest: Boolean)
    /** Since when the screen is off, or the box awake again behind it. */
    private var off: Long? = null
    private var last: Look? = null

    @Synchronized fun screen(on: Boolean, elapsed: Long) { off = if (on) null else off ?: elapsed }

    @Synchronized fun now(elapsed: Long): Boolean = off?.let { sleeps || elapsed - it < RUNS } ?: false

    /** Asked every few seconds; [awake] stands still while the box sleeps. True: it has slept since the last time. */
    @Synchronized fun look(elapsed: Long, awake: Long): Boolean {
        val l = last; val since = off
        val slept = l != null && elapsed - l.elapsed - (awake - l.awake) > 30_000
        if (slept && l != null && l.off && !l.rest) learn(true)
        if (since != null) { if (slept) off = elapsed else if (sleeps && elapsed - since > HOURS) learn(false) }
        last = Look(elapsed, awake, off != null, now(elapsed))
        return slept
    }

    private fun learn(v: Boolean) { if (v != sleeps) { sleeps = v; save(v) } }

    private companion object { const val RUNS = 300_000L; const val HOURS = 3 * 3_600_000L }
}
