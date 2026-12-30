package ir.kashi.tv

import org.json.JSONObject

/**
 * What was on when the box went off, for one question after it is on again: who had found that channel would have to find it a
 * second time. [boot] is another one for each start of the box.
 */
class Last(stored: String?, private val save: (String?) -> Unit, private val boot: String) {
    data class On(val kind: String, val value: String, val label: String)

    private var on: On? = null
    private var written = 0L
    /** Since when nothing is on any more. */
    private var off = 0L
    /** From before this start, with the moment it was seen on last; until it was asked about. */
    private var before: Pair<On, Long>? = null
    /** When it last went on with nobody asked; 0: it did not. */
    private var itself = 0L
    /** It had gone on by itself, and soon after that the box went off once more: it may be the very thing that brings the box down. */
    var again = false; private set

    init {
        runCatching { JSONObject(stored!!).let { Triple(On(it.getString("kind"), it.getString("value"), it.getString("label")) to it.getLong("at"), it.getString("boot"), it.optLong("itself")) } }.getOrNull()?.let { (was, of, by) ->
            // Kashi alone was started anew: it may be on still, and is forgotten once it is not
            if (of == boot) { on = was.first; written = was.second; itself = by } else { before = was; again = by > 0 && was.second - by in 0 until SOON }
        }
    }

    /** Every few seconds: what is on at the moment [now]; null: nothing, or nothing that could be brought back. */
    @Synchronized fun look(now: Long, what: On?) {
        if (what != null) {
            off = 0; before = null                         // somebody has found something already
            if (what != on || now - written !in 0 until AGAIN) { on = what; written = now; write() }
        } else if (on != null) {
            // between two channels there is nothing for a moment
            if (off == 0L || now < off) off = now else if (now - off >= OVER) { on = null; save(null) }
        }
    }

    /** The TV was switched off: nobody wants that back by itself. The box may be asleep a moment later. What is from before this start is still to be asked about. */
    @Synchronized fun off() { if (on != null) { on = null; off = 0; if (before == null) save(null) } }

    /** What is to be asked about after this start, and for how long it was gone. What was kept is not lost by a power that comes and goes. */
    @Synchronized fun asks(now: Long): Pair<On, Long>? {
        val (what, at) = before ?: return null
        val gone = now - at
        if (gone < -OVER) return null                      // the clock is not right yet
        if (gone > LONG) { done(); return null }
        return what to maxOf(0L, gone)
    }

    /** It was asked about, or it is too late for it. [itself]: this is the moment at which it goes on with nobody asked. */
    @Synchronized fun done(itself: Long = 0) { this.itself = itself; if (before != null) { before = null; if (on == null) save(null) } }

    private fun write() = on!!.let { save(JSONObject().put("boot", boot).put("kind", it.kind).put("value", it.value).put("label", it.label).put("at", written).put("itself", itself).toString()) }

    companion object {
        /** It is written down anew this often, so that one knows when the power went. */
        private const val AGAIN = 5 * 60_000L
        private const val OVER = 60_000L
        private const val LONG = 12 * 3_600_000L
        private const val SOON = 10 * 60_000L
        /** After a short time without power it goes on by itself; after a longer one somebody has to want it. */
        const val SHORT = 30 * 60_000L
        const val FILE = "file"
    }
}
