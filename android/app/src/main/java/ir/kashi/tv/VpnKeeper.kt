package ir.kashi.tv

/**
 * Whether to start the VPN now, asked every few seconds. After a power cut the box is up minutes
 * before the modem, often with a clock years behind (no battery), and nobody is there to press
 * Connect: so it waits for a network, then for the clock (TLS and VMess refuse a wrong one), then
 * tries, and tries again more and more slowly.
 */
object VpnKeeper {
    enum class Step { NOTHING, WAIT_NETWORK, WAIT_CLOCK, CONNECT }

    data class Now(
        val wanted: Boolean,
        /** Android's VPN consent is given and a config is selected. */
        val ready: Boolean,
        /** Connected, or on its way. */
        val up: Boolean,
        /** How long there has been a network; null: there is none. */
        val networkForMs: Long?,
        val clockOk: Boolean,
        val sinceTryMs: Long,
        /** Tries since the last time it was up. */
        val tries: Int
    )

    /** The clock may never come right (its server blocked): after this the VPN is tried anyway. */
    const val CLOCK_WAIT_MS = 120_000L

    fun next(n: Now): Step = when {
        !n.wanted || !n.ready || n.up -> Step.NOTHING
        n.networkForMs == null -> Step.WAIT_NETWORK
        !n.clockOk && n.networkForMs < CLOCK_WAIT_MS -> Step.WAIT_CLOCK
        n.sinceTryMs < backoffMs(n.tries) -> Step.NOTHING
        else -> Step.CONNECT
    }

    fun backoffMs(tries: Int): Long = when (tries) { 0 -> 0L; 1 -> 15_000L; 2 -> 30_000L; 3 -> 60_000L; else -> 120_000L }
}

/** An app kept out of the VPN, said in IRNetFree's per-app settings ("allow": only these; "disallow": all but these). */
object Bypass {
    fun has(mode: String, apps: List<String>, pkg: String): Boolean = when (mode) {
        "allow" -> pkg !in apps
        "disallow" -> pkg in apps
        else -> false
    }

    fun set(mode: String, apps: List<String>, pkg: String, bypass: Boolean): Pair<String, List<String>> = when {
        mode == "allow" -> "allow" to if (bypass) apps - pkg else (apps + pkg).distinct()
        // the list kept under "off" is one nobody applies: it does not come back to life here
        mode == "off" -> if (bypass) "disallow" to listOf(pkg) else "off" to apps
        else -> "disallow" to if (bypass) (apps + pkg).distinct() else apps - pkg
    }
}
