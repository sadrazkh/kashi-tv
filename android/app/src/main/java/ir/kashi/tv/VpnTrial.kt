package ir.kashi.tv

import com.irnetfree.vpn.core.ServerLabel

/**
 * A server that was just chosen, on trial: whoever chose it may be in another country, so one that nothing goes
 * through must not keep the box cut off. The way back is written down before the choice is made ([keep]), as the
 * power may go in the middle; [kept] is what an earlier run left behind.
 */
class Trials(kept: String?, private val keep: (String?) -> Unit) {
    /** [back]: the last selection that worked; null: there is none. [found]: it was the fastest, not picked by hand. */
    class Trial(val id: String, val back: String?, val found: Boolean, private val began: Long) {
        fun left(now: Long): Long = (began + LIMIT_MS - now).coerceIn(0, LIMIT_MS)
    }
    enum class Step { WAIT, PROVED, BACK, STAY, LEFT }

    var kept: String? = kept; private set
    @Volatile var on: Trial? = null; private set

    /** [was]: the selection until now, and [fine]: as far as is known it works. On trial itself, it is no way back. */
    fun begin(id: String, was: String, fine: Boolean, found: Boolean, now: Long): Trial {
        val back = (if (on != null) on?.back else was.takeIf { fine })?.takeIf { it.isNotEmpty() && it != id }
        kept = back; keep(back)
        return Trial(id, back, found, now).also { on = it }
    }

    /** [chosen]: the selection now. [through]: something came back through it. [failed]: the connection itself gave up. */
    fun next(chosen: String, through: Boolean, failed: Boolean, now: Long): Step {
        val t = on ?: return Step.LEFT
        return when {
            chosen != t.id -> Step.LEFT                     // somebody chose another on the TV itself
            through -> Step.PROVED
            !failed && t.left(now) > 0 -> Step.WAIT
            t.back != null -> Step.BACK
            else -> Step.STAY
        }
    }

    fun over() { on = null; kept = null; keep(null) }

    companion object {
        const val LIMIT_MS = 30_000L

        /**
         * Whether something goes through; null: not known. [own]: a round trip made here, and [theirs]: IRNetFree's word,
         * said once after a connect. It says no as well where no app happened to send anything for some seconds, as on a
         * TV that nobody watches: that counts only when it is of data that does not come back ([stalled]).
         */
        fun works(own: Boolean?, theirs: Boolean?, stalled: Boolean): Boolean? = when {
            own == null -> true.takeIf { theirs == true }
            stalled && theirs == false -> false
            else -> own
        }
    }
}

/**
 * What of a server and of a subscription may leave the box: a name and a country, never where it is nor what opens it.
 * IRNetFree names one without a name by its address, and its messages quote addresses and links.
 */
object Discreet {
    private val SECRET = listOf(
        """\S*://\S*""",                                                                       // a link of any kind
        """[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}""",
        """(?:\S*@)?\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:/\S*)?""",
        """\[?[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\]?(?::\d+)?""",
        """(?:\S*@)?(?:[a-z0-9_-]+\.)+[a-z][a-z0-9-]+(?::\d+)?(?:/\S*)?""",
        """:\d{3,5}(?!\d)|(?:port|پورت)\s*:?\s*\d{2,5}(?!\d)""",
        """[a-z0-9+/=]{20,}|[a-z0-9+/=_-]{40,}"""                                              // a key or a password
    ).map { Regex(it, RegexOption.IGNORE_CASE) }
    private val CONTROLS = Regex("[\\u0000-\\u001f\\u007f\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]")
    private val EMPTY = Regex("""\(\s*\)|\[\s*\]|\{\s*\}""")
    private const val EDGE = " -–—|·•:,;/@_=#"

    data class Shown(val name: String, val country: String)

    fun text(s: String): String {
        val t = SECRET.fold(s.take(600).replace(CONTROLS, " ")) { a, r -> a.replace(r, " ") }
        return t.replace(EMPTY, " ").replace(Regex("\\s+"), " ").trim { it in EDGE }
    }

    private fun name(s: String, address: String): String? =
        text(if (address.length < 3) s else s.replace(address, " ", ignoreCase = true)).take(60).trim().takeIf { n -> n.any { it.isLetterOrDigit() } }

    /** The [n]th server of the list, which is what one without a name is called by. The flag in the name is told as its country. */
    fun server(name: String, address: String, n: Int): Shown {
        val flag = ServerLabel.flagIn(name)
        return Shown(name(if (flag == null) name else ServerLabel.withoutFlag(name, flag), address) ?: "سرور ${Names.digits(n)}", if (flag == null) "" else country(flag))
    }

    /** The same as one name, its flag left in: what phones from before the servers' page show. */
    fun label(name: String, address: String, n: Int): String = name(name, address) ?: "سرور ${Names.digits(maxOf(n, 1))}"

    fun sub(name: String, n: Int): String = name(name, "") ?: "اشتراک ${Names.digits(n)}"

    private fun country(flag: String): String = String(CharArray(2) { 'A' + (flag.codePointAt(it * 2) - 0x1F1E6) })
}
