package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow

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
