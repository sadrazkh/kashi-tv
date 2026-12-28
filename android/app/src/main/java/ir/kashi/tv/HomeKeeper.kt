package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONObject

/**
 * Whether Kashi's own screen is to be opened now, asked every second for two minutes after a start of the box. Nobody is
 * there to press anything then, the way in may be ready later than Kashi is, and the box's own launcher often comes late
 * and lays itself over it. A new one of these for each start.
 */
class HomeKeeper {
    enum class Step { WAIT, COME, DONE }

    /** What is on the TV, as far as this box tells. QUESTION: Kashi, under a small window such as Android's questions. */
    enum class Front { KASHI, QUESTION, LAUNCHER, APP, UNKNOWN }

    data class Now(
        /** Since Kashi was told of the start. */
        val ms: Long,
        val front: Front,
        /** Somebody left Kashi on purpose, or opened something with it: the TV is theirs. */
        val used: Boolean,
        /** There is a sound: somebody watches something, also where it cannot be told what is in front. */
        val playing: Boolean,
        /** Something on this box may open a screen. */
        val way: Boolean,
        /** How often Kashi's screen has come so far. A launcher may be over it again before anybody looks here. */
        val comes: Int
    )

    private var there = false
    private var tried: Long? = null
    private var comes: Int? = null
    /** How often something came over Kashi in this start. */
    var covered = 0
        private set

    fun next(n: Now): Step {
        val shows = n.front == Front.KASHI || n.front == Front.QUESTION
        if (shows || n.comes != (comes ?: n.comes)) there = true
        comes = n.comes
        if (!shows && there && n.front != Front.APP) { there = false; covered++ }
        return when {
            n.used || n.ms > WATCH_MS || covered > (if (n.front == Front.UNKNOWN) BACK_UNSEEN else BACK) -> Step.DONE
            there || n.front == Front.APP || n.playing || !n.way -> Step.WAIT
            tried.let { it != null && n.ms - it < AGAIN_MS } -> Step.WAIT
            else -> { tried = n.ms; Step.COME }
        }
    }

    /** What the TV asks for, so that Kashi is there after the next start too. */
    enum class Wish { NOTHING, HOME, OVER }

    companion object {
        const val WATCH_MS = 120_000L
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

    /** [by]: what told of it, at [at]. [quick]: a start out of a sleep, which Android does not count. */
    @Synchronized fun told(by: String, at: Long, quick: Boolean = false) {
        if (quick) { o = JSONObject().put("boot", boot).put("from", at); answered.value = false }
        if (!o.has("told")) { o.put("told", at - o.optLong("from")).put("by", by.substringAfterLast('.')); write() }
    }

    /** Kashi's screen is there, by this [way]; the first time counts. */
    @Synchronized fun came(way: String) {
        if (!o.has("came")) { o.put("came", elapsed() - o.optLong("from")).put("way", way); write() }
    }

    @Synchronized fun covered(times: Int) { if (times != o.optInt("covered")) { o.put("covered", times); write() } }
    @Synchronized fun answer() { answered.value = true; o.put("answered", true); write() }
    /** Asked again in this start, as a phone wants it. */
    fun ask() { answered.value = false }

    /** {told, by, came, way, covered}, the times in ms after the start; what did not happen is not in it. */
    @Synchronized fun json(): JSONObject = JSONObject().also { for (k in listOf("told", "by", "came", "way", "covered")) if (o.has(k)) it.put(k, o.get(k)) }

    private fun write() = save(o.put("at", elapsed()).toString())
}
