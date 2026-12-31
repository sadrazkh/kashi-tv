package ir.kashi.tv

/**
 * An app that hung while it was away. Android keeps it, and from then on each opening of it brings an empty screen: YouTube for TV
 * did so on a real box for an hour. Android itself ends such a one only when a key was pressed at it and nothing answered.
 *
 * It is known by what Android itself goes by: the app is in front and no window of it takes the keys. One that has only
 * just started may need its time for that, so only one that had been running before it was opened is held for hung.
 */
object Hung {
    /** How long after the opening it is looked at, and after that once more: one that is slow is through by then. */
    val LOOKS = longArrayOf(3_000, 2_500)

    /** For the shell. [pkg] is the name of an app on this box. */
    fun ask(pkg: String) = "dumpsys window | grep -E 'mCurrentFocus=|mFocusedApp='; p=\$(pidof $pkg) && ps -o ETIME= -p \${p%% *}"

    /** Whether the answer to [ask] says so, this long after the app was opened. */
    fun says(said: String, pkg: String, sinceMs: Long): Boolean {
        val lines = said.lines().map { it.trim() }
        // the last ones: Android begins with how it was when an app last did not answer
        val focus = lines.lastOrNull { it.startsWith("mCurrentFocus=") } ?: return false
        val app = lines.lastOrNull { it.startsWith("mFocusedApp=") } ?: return false
        val runs = lines.lastOrNull { it.isNotEmpty() }?.let(::seconds) ?: return false
        return focus == "mCurrentFocus=null" && " $pkg/" in app && runs * 1000 > sinceMs + 2_000
    }

    /** For the shell: which app is in front. An app that hangs has no window that could be asked, and Android knows it all the same. */
    const val FRONT = "dumpsys window | grep mFocusedApp="

    /** The app in the answer to [FRONT]; null: none. */
    fun front(said: String): String? = said.lines().lastOrNull { "mFocusedApp=" in it }?.let { Regex(" u\\d+ ([\\w.]+)/").find(it)?.groupValues?.get(1) }

    /** As ps says how long one has been running: 03:27, 01:07:23, 2-01:07:23. */
    private fun seconds(s: String): Long? = Regex("(?:(\\d+)-)?(?:(\\d+):)?(\\d+):(\\d+)").matchEntire(s)
        ?.groupValues?.drop(1)?.map { it.toLongOrNull() ?: 0 }?.let { (d, h, m, sec) -> ((d * 24 + h) * 60 + m) * 60 + sec }
}
