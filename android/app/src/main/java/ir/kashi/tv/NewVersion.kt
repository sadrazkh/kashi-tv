package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONObject
import java.io.File

/**
 * Whether a newer Kashi is out, and whether the TV and the phones ask about it now. «بعداً» is good for a day,
 * over restarts too. [now]: Kashi's clock, [elapsed]: the ms since the box was started.
 */
class NewVersion(private var later: Long, private val save: (Long) -> Unit, private val now: () -> Long, private val elapsed: () -> Long,
                 private val mine: String = BuildConfig.VERSION_NAME) {
    /** The last final release when it is newer than this Kashi, else empty. */
    @Volatile var latest = ""
        private set
    /** The one that is asked about; empty: nothing is asked. */
    val ask = MutableStateFlow("")

    /** [tag]: the last final release; empty: there is none. */
    @Synchronized fun found(tag: String) { latest = if (tag.isNotEmpty() && Installer.isNewer(tag, mine)) tag else ""; follow() }

    /** The day of «بعداً» goes by. */
    @Synchronized fun follow() { ask.value = if (quiet()) "" else latest }

    @Synchronized fun later() { later = maxOf(1, now()); save(later); follow() }

    /**
     * Somebody said «بعداً» not a day ago. A box that woke in the past does not know how long ago it was: it is
     * left alone until its clock is right, or it has been on for a day.
     */
    @Synchronized fun quiet(): Boolean {
        if (later == 0L) return false
        val since = now() - later
        return if (since >= 0) since < DAY else elapsed() < DAY
    }

    private companion object { const val DAY = 86_400_000L }
}

/**
 * What a version brings, in a few words, for the one before the TV who is asked whether it is to be put on. Each release has them with it
 * (whatsnew.json), its own and those of the versions before it: a box may have missed some. [get]: that file of a version; null: it did not come.
 */
class WhatsNew(private val file: File, private val get: (String) -> String?, private val mine: String = BuildConfig.VERSION_NAME) {
    /** The newest first; empty: nobody knows, and nothing is said of it. */
    val lines = MutableStateFlow<List<Words>>(emptyList())

    /** [latest]: the last final release. Not for the main thread. */
    @Synchronized fun of(latest: String) {
        if (latest.isEmpty() || !Installer.isNewer(latest, mine)) { lines.value = emptyList(); return }
        var text = runCatching { file.readText() }.getOrDefault("")
        if (!tells(text, latest)) runCatching { get(latest) }.getOrNull()?.takeIf { tells(it, latest) }?.let { text = it; runCatching { file.writeText(it) } }
        lines.value = read(text, mine, latest)
    }

    companion object {
        /** More than these nobody reads there. */
        const val MOST = 6
        private const val LONG = 90
        private val AND_MORE = Words("و چند چیز دیگر", "And some more")

        private fun tells(text: String, version: String) = runCatching { JSONObject(text).has(version) }.getOrDefault(false)

        /** Of the versions after [mine], up to [latest]. */
        fun read(text: String, mine: String, latest: String): List<Words> = runCatching {
            val o = JSONObject(text)
            val all = o.keys().asSequence().filter { Installer.isNewer(it, mine) && !Installer.isNewer(it, latest) }
                .sortedWith { a, b -> if (Installer.isNewer(a, b)) -1 else if (Installer.isNewer(b, a)) 1 else 0 }.toList().flatMap { v ->
                    val fa = o.getJSONObject(v).getJSONArray("fa"); val en = o.getJSONObject(v).getJSONArray("en")
                    (0 until minOf(fa.length(), en.length())).map { Words(fa.getString(it).trim().take(LONG), en.getString(it).trim().take(LONG)) }
                }.filter { it.fa.isNotEmpty() && it.en.isNotEmpty() }
            if (all.size > MOST) all.take(MOST - 1) + AND_MORE else all
        }.getOrDefault(emptyList())
    }
}
