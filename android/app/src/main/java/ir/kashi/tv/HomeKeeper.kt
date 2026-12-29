package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONObject

/**
 * Whether Kashi's own screen is to be opened now, asked every second for two minutes after a start of the box. Nobody is
 * there to press anything then, the way in may be ready later than Kashi is, and the box's own launcher often comes late
 * and lays itself over it. A new one of these for each start. [fresh]: the box has only just come up, and nobody can have done
 * much with it before Kashi looks here.
 */
class HomeKeeper(private val fresh: Boolean = false) {
    enum class Step { WAIT, COME, DONE }

    /** What is on the TV, as far as this box tells. QUESTION: Kashi, under a small window such as Android's questions. */
    enum class Front { KASHI, QUESTION, LAUNCHER, APP, UNKNOWN }

    /** What Kashi waits for: an app that somebody opened, a sound, something that may open a screen, its own screen that is on its way. */
    enum class Wait { APP, SOUND, WAY, COMING }

    data class Now(
        /** Since the first sign of the start. */
        val ms: Long,
        val front: Front,
        /** Somebody left Kashi on purpose, or opened something with it: the TV is theirs. */
        val used: Boolean,
        /** There is a sound: somebody watches something, also where it cannot be told what is in front. */
        val playing: Boolean,
        /** Something on this box may open a screen. */
        val way: Boolean,
        /** How often Kashi's screen has come so far. A launcher may be over it again before anybody looks here. */
        val comes: Int,
        /** When Android told of the start itself, as [ms]; 0: that was the first sign. */
        val heard: Long = 0
    )

    private var there = false
    private var tried: Long? = null
    private var comes: Int? = null
    /** Neither a launcher nor Kashi was seen in this start: nobody had anything to open an app with. */
    private var untouched = fresh
    /** Why Kashi's screen is not there yet; null: it is, or it is not brought any more. */
    var wait: Wait? = null
        private set
    /** How often something came over Kashi in this start. */
    var covered = 0
        private set
    /** Of those, how many before Android told of the start: till then everything comes by itself, and nobody is against Kashi. */
    private var before: Int? = null

    fun next(n: Now): Step {
        val shows = n.front == Front.KASHI || n.front == Front.QUESTION
        if (shows || n.comes != (comes ?: n.comes)) there = true
        comes = n.comes
        if (!shows && there && n.front != Front.APP) { there = false; covered++ }
        if (shows || n.comes > 0 || n.front == Front.LAUNCHER) untouched = false
        if (n.heard > 0 && before == null) before = covered
        val done = n.used || n.ms - n.heard > WATCH_MS || covered - (before ?: 0) > (if (n.front == Front.UNKNOWN) BACK_UNSEEN else BACK)
        wait = when {
            done || there -> null
            // the box's own welcome or advertisement, and a launcher that does not say it is one, are apps too: such a one is come over, once
            n.front == Front.APP && !untouched -> Wait.APP
            // a launcher may play something by itself; in the first moments after a start nobody listens to it
            n.playing && !(fresh && n.front == Front.LAUNCHER) -> Wait.SOUND
            !n.way -> Wait.WAY
            else -> Wait.COMING
        }
        return when {
            done -> Step.DONE
            wait != Wait.COMING || tried.let { it != null && n.ms - it < AGAIN_MS } -> Step.WAIT
            else -> { tried = n.ms; Step.COME }
        }
    }

    /** What the TV asks for, so that Kashi is there after the next start too. */
    enum class Wish { NOTHING, HOME, OVER }

    companion object {
        const val WATCH_MS = 120_000L
        /** A box whose first sign comes later than this after its start may have been in use by then. */
        const val FRESH_MS = 120_000L
        /** A slow box needs seconds to show a screen, and a launcher some to be done with coming. */
        const val AGAIN_MS = 5_000L
        /**
         * A launcher that starts late comes over Kashi once or twice. One that does it a fourth time does it on purpose, or
         * somebody presses Home: two that push each other aside for two minutes are worse than the wrong one of them.
         */
        const val BACK = 3
        /** Where it cannot be told what came (RemoteKeys is off, Android 12 and later) it may be an app somebody opened: that is come over once at most. */
        const val BACK_UNSEEN = 1

        /** [first]: no launcher here has a higher rank than an app may have. [opens]: a service of ours may open a screen. */
        fun wish(home: Boolean, keys: Boolean, first: Boolean, opens: Boolean): Wish =
            if (home || keys) Wish.NOTHING else if (first) Wish.HOME else if (opens) Wish.NOTHING else Wish.OVER
    }
}

/**
 * With the key service on, Kashi comes back from the box's own launcher at any time. A launcher that opens itself again each
 * time would make a TV that flickers for ever: after [times] within [ms] it is left alone until those are over.
 */
class Patience(private val times: Int = 6, private val ms: Long = 30_000) {
    private val at = ArrayDeque<Long>()
    fun may(now: Long): Boolean {
        while (at.isNotEmpty() && now - at.first() >= ms) at.removeFirst()
        if (at.size >= times) return false
        at.addLast(now)
        return true
    }
}

/**
 * How the last start of the box went for Kashi, for «درباره‌ی این باکس»: nobody sees it who could tell of it. And whether its
 * question about the home screen was answered, which is asked once in each start. [boot] is another one for each start,
 * [elapsed] the ms since it.
 */
class Starts(stored: String?, private val save: (String) -> Unit, private val boot: String, private val elapsed: () -> Long) {
    private var o = runCatching { JSONObject(stored ?: "{}") }.getOrDefault(JSONObject())
        .takeIf { it.optString("boot") == boot && it.optLong("at") <= elapsed() } ?: JSONObject().put("boot", boot)
    val answered = MutableStateFlow(o.optBoolean("answered"))

    /** Nothing has told of this start yet, and it is not long ago. */
    val early: Boolean
        @Synchronized get() = !o.has("told") && elapsed() < EARLY_MS

    /** [by]: what told of it first, at [at]. [quick]: a start out of a sleep, which Android does not count. [began]: when Kashi's process came up. */
    @Synchronized fun told(by: String, at: Long, quick: Boolean = false, began: Long? = null) {
        if (quick) { o = JSONObject().put("boot", boot).put("from", at); answered.value = false; waits = null }
        if (o.has("told")) return
        o.put("told", at - o.optLong("from")).put("by", by.substringAfterLast('.'))
        if (began != null && !quick) o.put("began", began)
        write()
    }

    /** Android's own word for it, which an earlier sign may have been before. */
    @Synchronized fun booted(at: Long) { if (!o.has("booted")) { o.put("booted", at - o.optLong("from")); write() } }

    /** Why Kashi's screen is not there, and since when. */
    private var waits: Pair<String, Long>? = null

    /** Until it comes for the first time: [why] it is not there (HomeKeeper.Wait), and what is [front] instead, of which the first look counts. */
    @Synchronized fun waits(why: String?, front: String) {
        if (!o.has("front")) { o.put("front", front); write() }
        if (o.has("came")) return
        if (why == waits?.first) return
        if (waits != null) { o.put("waited", waited()); write() }
        waits = why?.let { it to elapsed() }
    }

    private fun waited(): JSONObject = JSONObject(o.optJSONObject("waited")?.toString() ?: "{}").also { all -> waits?.let { (why, since) -> all.put(why, all.optLong(why) + elapsed() - since) } }

    /** Kashi's screen is there, by this [way]; the first time counts. */
    @Synchronized fun came(way: String) {
        if (o.has("came")) return
        if (waits != null) { o.put("waited", waited()); waits = null }
        o.put("came", elapsed() - o.optLong("from")).put("way", way); write()
    }

    @Synchronized fun covered(times: Int) { if (times != o.optInt("covered")) { o.put("covered", times); write() } }
    @Synchronized fun answer() { answered.value = true; o.put("answered", true); write() }
    /** Asked again in this start, as a phone wants it. */
    fun ask() { answered.value = false }

    /** {began, told, by, booted, front, waited, came, way, covered}, the times in ms after the start; what did not happen is not in it. */
    @Synchronized fun json(): JSONObject = JSONObject().also {
        for (k in listOf("began", "told", "by", "booted", "front", "waited", "came", "way", "covered")) if (o.has(k)) it.put(k, o.get(k))
        if (waits != null) it.put("waited", waited())
    }

    private fun write() = save(o.put("at", elapsed()).toString())

    companion object {
        /** The slowest box is long up by then; one of our services that comes later was turned on by somebody. */
        const val EARLY_MS = 180_000L
    }
}
