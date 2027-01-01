package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.time.ZoneId
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * «قفل کودک» (docs/api.md): what does not open on the TV without leave while it is on. Some apps are shut always, all of them beyond the
 * hours of the TV and after so many minutes a day, and Android's own settings, where all of this could be undone, as long as it is on at all.
 * A leave opens one of them, or all but what is shut always ([ALL]), for a while. The four digits give one without a phone.
 *
 * [now] is Kashi's clock, not to be believed before [sane]; [elapsed] the ms since this start of the box, which is another [boot] than the last.
 */
class Lock(stored: String?, private val save: (String) -> Unit, private val boot: String, private val sane: Long,
           private val now: () -> Long, private val zone: () -> ZoneId, private val elapsed: () -> Long) {
    /** Why something does not open: it is shut itself, it is not an hour of the TV, or today's share is used up. */
    enum class Why { APP, HOURS, LIMIT }

    /** [end]: ms of the start [boot]; [at] and [until]: by the clock, for the starts after it; 0: that was not to be believed. */
    private class Leave(val of: String, val boot: String, val end: Long, val at: Long, val until: Long)
    /** What is open for a while: [left] ms more, [until] by the clock. */
    class Open(val of: String, val left: Long, val until: Long)

    @Volatile var on = false
        private set
    /** What is shut always: packages, and [FILMS]. */
    @Volatile var apps = emptySet<String>()
        private set
    /** Minutes a day; 0: as many as one likes. */
    @Volatile var limit = 0
        private set
    /** The hours of the TV, in minutes of the day; null: all of them. The second may be before the first: then it goes past midnight. */
    @Volatile var hours: Pair<Int, Int>? = null
        private set
    /** The phones of the children, by their ids among the paired ones. */
    @Volatile var kids = emptySet<String>()
        private set
    /** Another number with each change that a phone would show. */
    @Volatile var n = 0L
        private set

    private var salt = ""
    private var pin = ""
    private var leaves = listOf<Leave>()
    private var day = 0L
    private var spent = 0L
    private var kept = 0L
    private var misses = 0
    private var rests = 0L

    init {
        runCatching {
            val o = JSONObject(stored ?: "{}")
            apps = texts(o.optJSONArray("apps")); kids = texts(o.optJSONArray("kids")); limit = o.optInt("limit"); n = o.optLong("n")
            hours = o.optJSONArray("hours")?.let { it.getInt(0) to it.getInt(1) }
            salt = o.optString("salt"); pin = o.optString("pin"); on = o.optBoolean("on") && pin.isNotEmpty()
            leaves = o.optJSONArray("leaves")?.let { a -> List(a.length()) { a.getJSONObject(it) }.map { Leave(it.getString("of"), it.getString("boot"), it.getLong("end"), it.getLong("at"), it.getLong("until")) } }.orEmpty()
            day = o.optLong("day"); spent = o.optLong("spent"); misses = o.optInt("misses")
        }
        // pulling the plug is no way round the rest after some wrong guesses
        if (misses >= MISSES) rests = elapsed() + REST_MS
    }

    val hasPin: Boolean get() = pin.isNotEmpty()
    fun isKid(phone: String) = phone in kids

    // ---- what opens

    /** Null: [of] opens. A leave for the one goes before all else, and one for [ALL] before the hours and the share of the day alone. */
    @Synchronized fun why(of: String): Why? = when {
        !on || left(of) > 0 -> null
        of == SETTINGS || of in apps -> Why.APP
        left(ALL) > 0 -> null
        toClose() == 0L -> Why.HOURS
        limit > 0 && today() >= limit * 60_000L -> Why.LIMIT
        else -> null
    }

    /** How many ms [of], which is open now, stays so; null: nothing ends it. */
    @Synchronized fun endsIn(of: String): Long? {
        if (!on) return null
        val free = if (of == SETTINGS || of in apps) 0L else listOfNotNull(toClose(), if (limit > 0) maxOf(0L, limit * 60_000L - today()) else null).minOrNull() ?: return null
        return maxOf(free, left(of), if (of == SETTINGS || of in apps) 0L else left(ALL))
    }

    private fun right() = now() >= sane
    private fun there() = Instant.ofEpochMilli(now()).atZone(zone())

    /** ms until the hours of the TV are over; 0: they are; null: there are none, or nobody knows what time it is. */
    private fun toClose(): Long? {
        val (from, to) = hours ?: return null
        if (!right()) return null
        val t = there(); val m = t.hour * 60 + t.minute
        val open = if (from < to) m in from until to else m >= from || m < to
        return if (open) Math.floorMod(to - m, 1440) * 60_000L - t.second * 1000L else 0L
    }

    /** What was watched today. A day begins at [DAWN]: who sits there past midnight has no new share. */
    private fun today(): Long {
        if (!right()) return spent
        val d = there().minusHours(DAWN).toLocalDate().toEpochDay()
        // a box may wake up yesterday, and that is no new day. One that still says so after a while is right
        if (d > day || d < day && elapsed() > LATE) { day = d; spent = 0; kept = 0 }
        return spent
    }
    /** ms of today, for the phones. */
    @Synchronized fun used(): Long = today()

    /** Something other than Kashi's tiles was on the TV for so long. */
    @Synchronized fun spend(ms: Long) {
        if (!on) return
        today(); spent += ms
        // to the flash once a minute: more than that nobody wins by pulling the plug
        if (spent - kept >= 60_000) { kept = spent; write() }
    }

    // ---- leaves

    /** For so many minutes, or [NIGHT]. What was given before for the same gives way to it. */
    @Synchronized fun leave(of: String, minutes: Int) {
        val ms = if (minutes == NIGHT) night() else minutes * 60_000L; val t = if (right()) now() else 0L
        leaves = leaves.filter { it.of != of && left(it) > 0 } + Leave(of, boot, elapsed() + ms, t, if (t > 0) t + ms else 0)
        changed()
    }

    /** Until the next [DAWN]; where nobody knows the time, an evening's length. */
    private fun night(): Long {
        if (!right()) return 4 * 3_600_000L
        val t = there(); val dawn = t.toLocalDate().atTime(DAWN.toInt(), 0).atZone(zone()).let { if (it.isAfter(t)) it else it.plusDays(1) }
        return dawn.toInstant().toEpochMilli() - t.toInstant().toEpochMilli()
    }

    /** It is over now. False: there was none. */
    @Synchronized fun end(of: String): Boolean = leaves.any { it.of == of && left(it) > 0 }.also { if (it) { leaves = leaves.filter { l -> l.of != of }; changed() } }

    private fun left(l: Leave): Long = if (l.boot == boot) l.end - elapsed() else now().let { t -> if (right() && l.until > 0 && t >= l.at - 60_000) l.until - t else 0L }
    private fun left(of: String): Long = leaves.filter { it.of == of }.maxOfOrNull(::left)?.coerceAtLeast(0) ?: 0
    @Synchronized fun open(): List<Open> = leaves.map { Open(it.of, left(it), now() + left(it)) }.filter { it.left > 0 }

    // ---- the four digits

    /** ms until they may be tried again; 0: now. */
    @Synchronized fun waits(): Long = maxOf(0L, rests - elapsed())

    /** After [MISSES] wrong ones each further guess waits for [REST_MS]: all ten thousand of them take a month. */
    fun opens(given: String): Boolean = synchronized(door) {
        // one guess after the other, and nobody who asks for anything else waits for that work
        val (salt, pin) = synchronized(this) { if (pin.isEmpty() || waits() > 0) return false; salt to pin }
        val right = MessageDigest.isEqual(hash(plain(given), salt).toByteArray(), pin.toByteArray())
        synchronized(this) { if (right) { if (misses > 0) { misses = 0; write() } } else { if (++misses >= MISSES) rests = elapsed() + REST_MS; write() } }
        right
    }
    private val door = Any()

    // ---- what a phone of the grown-ups changes

    /** What of [o] is there, all of it or nothing; null: done. */
    @Synchronized fun set(o: JSONObject, phones: Set<String>, by: String): Words? {
        fun wrong() = Words("درخواست خوانا نبود", "The request could not be read")
        val digits = if (o.has("pin")) plain(o.optString("pin")).also { if (!PIN.matches(it)) return Words("رمز باید چهار رقم باشد", "The PIN has four digits") } else null
        val on = if (o.has("on")) o.opt("on") as? Boolean ?: return wrong() else this.on
        val apps = if (o.has("apps")) o.optJSONArray("apps")?.takeIf { it.length() <= 500 }?.let(::texts)?.takeIf { all -> all.all { it == FILMS || Api.APP.matches(it) } } ?: return wrong() else this.apps
        val kids = if (o.has("kids")) o.optJSONArray("kids")?.let(::texts) ?: return wrong() else this.kids
        val limit = if (o.has("limit")) (o.opt("limit") as? Int)?.takeIf { it in 0..1440 } ?: return wrong() else this.limit
        val hours = if (!o.has("hours")) this.hours else if (o.isNull("hours")) null else o.optJSONArray("hours")
            ?.takeIf { it.length() == 2 }?.let { it.optInt(0, -1) to it.optInt(1, -1) }?.takeIf { (a, b) -> a in 0..1439 && b in 0..1439 && a != b } ?: return wrong()
        if (on && digits == null && pin.isEmpty()) return Words("اول یک رمز چهار رقمی بگذار", "First choose a PIN of four digits")
        if (digits != null) { salt = hex(ByteArray(16).also(SecureRandom()::nextBytes)); pin = hash(digits, salt); misses = 0; rests = 0 }
        // what was given while it was on is not there again when it comes back
        if (on != this.on) leaves = emptyList()
        this.on = on; this.apps = apps; this.limit = limit; this.hours = hours
        // the one in this hand stays a grown-up's: nobody could take it back with it
        this.kids = kids.filter { it in phones && it != by }.toSet()
        changed()
        return null
    }

    /** A phone that came with the TV's own code while the lock is on is taken for a child's: whoever sits there could read that code. */
    @Synchronized fun came(phone: String) { if (on) { kids = kids + phone; changed() } }
    @Synchronized fun grownUp(phone: String) { if (phone in kids) { kids = kids - phone; changed() } }
    /** Whoever is not paired any more is nobody's child here. */
    @Synchronized fun only(phones: Set<String>) { if (kids.any { it !in phones }) { kids = kids.filter { it in phones }.toSet(); changed() } }

    /** One more that is shut always. */
    @Synchronized fun shutToo(app: String) { if (on && app !in apps) { apps = apps + app; changed() } }

    private fun changed() { n++; write() }
    private fun write() = save(JSONObject().put("on", on).put("apps", JSONArray(apps)).put("kids", JSONArray(kids)).put("limit", limit).put("n", n).put("hours", hours?.let { JSONArray(listOf(it.first, it.second)) })
        .put("salt", salt).put("pin", pin).put("day", day).put("spent", spent).put("misses", misses)
        .put("leaves", JSONArray(leaves.map { JSONObject().put("of", it.of).put("boot", it.boot).put("end", it.end).put("at", it.at).put("until", it.until) })).toString())

    companion object {
        /** Android's settings, and taking apps off. */
        const val SETTINGS = "settings"
        /** Kashi's own films, files and the archive. */
        const val FILMS = "films"
        /** All but what is shut always. */
        const val ALL = ""
        /** Instead of minutes: until the next [DAWN]. */
        const val NIGHT = -1
        const val DAWN = 5L
        const val MISSES = 5
        const val REST_MS = 300_000L
        /** A clock that is not right by now does not get so by itself. */
        private const val LATE = 900_000L
        private val PIN = Regex("[0-9]{4}")
        /** Something a leave can be for. */
        fun isName(of: String) = of == ALL || of == FILMS || of == SETTINGS || Api.APP.matches(of)
        fun said(why: Why, label: String) = when (why) {
            Why.APP -> tx("$label قفل است", "$label is locked")
            Why.HOURS -> tx("الان وقت تلویزیون نیست", "It’s not TV time now")
            Why.LIMIT -> tx("سهم امروز تلویزیون تمام شد", "That was all the TV for today")
        }

        /** Written with the digits of whichever keyboard. */
        private fun plain(s: String) = s.map { if (it.isDigit()) '0' + Character.digit(it, 10) else it }.joinToString("")
        private fun texts(a: JSONArray?): Set<String> = (0 until (a?.length() ?: 0)).map { a!!.optString(it) }.filter { it.isNotEmpty() }.toSet()
        private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
        private fun hash(pin: String, salt: String) = hex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(PBEKeySpec(pin.toCharArray(), salt.toByteArray(), 20_000, 256)).encoded)
    }
}

/** Who wants something of the TV on this thread: what is locked is told to a phone in its answer, and to the one before the TV there. */
object Asker {
    const val PHONE = "phone"
    /** What the family has put there for its hour (DailyBox). */
    const val FAMILY = "family"
    private val who = ThreadLocal<String?>()
    val now: String? get() = who.get()
    fun <T> of(whom: String, what: () -> T): T {
        val before = who.get()
        who.set(whom)
        try { return what() } finally { who.set(before) }
    }
}

/** A phone wanted to open what is locked: it is told so, and asks for a leave or gives one (Api). */
class Locked(val of: String, val label: String, val why: Lock.Why) : RuntimeException(null, null, false, false)

/**
 * What the TV shows instead of [of]. [over]: the app lies behind Kashi's screen, and is gone back to; else [again] opens it.
 * [told]: who was asked for a leave.
 */
data class Shut(val id: String, val of: String, val label: String, val why: Lock.Why, val over: Boolean = false, val step: Step = Step.LOCKED, val told: List<String> = emptyList(), val again: (() -> String?)? = null) {
    enum class Step { LOCKED, ASKS, ASKED, NO }
    /** For what the leave is to be: the one thing, or the time. */
    val leave get() = if (why == Lock.Why.APP) of else Lock.ALL
}
