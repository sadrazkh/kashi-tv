package ir.kashi.tv

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.TrafficStats
import android.os.Build
import android.os.SystemClock
import android.util.Log
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import hev.htproxy.TProxyService
import java.io.File

/** How much internet the box uses ([Usage]), counted with no permission: Android tells every app what each line of the box has carried. */
class UsageBox(private val ctx: Context, private val parts: Kashi.Parts, boot: String) {
    /** Read at the first need of it: a start has better things to do. */
    val sums by lazy { Usage(File(ctx.filesDir, "usage"), boot, BuildConfig.BUILT_AT, parts.clock::ms, { parts.clock.zone }, SystemClock::elapsedRealtime) }
    private val net = ctx.getSystemService(ConnectivityManager::class.java)
    /** Which of [WAYS] tells it; empty: none did yet. */
    @Volatile var how = ""
        private set

    /** Null: nothing was counted yet, or this box does not tell. After a start it tells what it had before, and waits for no line. */
    fun told(): Usage? = sums.takeIf { how.isNotEmpty() || it.any }
    /** Kashi or the box is about to end. */
    fun last() { runCatching { look() }; sums.keep() }

    /** Every few seconds; what it asks waits for no line. */
    fun look() {
        val real = lines()
        val tun = if (VpnState.state.value == ConnState.CONNECTED && TProxyService.available) runCatching { TProxyService.TProxyGetStats() }.getOrNull()?.takeIf { it.size >= 4 }?.let { it[1] + it[3] } ?: 0L else null
        sums.look(real, tun, LiveWay.told(ctx, if (parts.filmApp.front()) FilmApp.PKG else LiveWay.PKG), parts.box::uses)
    }

    /** The Wi-Fi and the cable, never the VPN's own line: what goes by that passes these too. */
    private fun lines(): Map<String, Long> {
        val names = net.allNetworks.mapNotNull { n ->
            val c = net.getNetworkCapabilities(n) ?: return@mapNotNull null
            if (c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) || !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) || !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) null
            else net.getLinkProperties(n)?.interfaceName
        }.distinct()
        return names.mapNotNull { name -> carried(name)?.let { name to it } }.toMap()
    }

    /** Both ways, since the box was started; null: it is not told. */
    private fun carried(line: String): Long? = WAYS.firstNotNullOfOrNull { (name, ask) ->
        runCatching { ask(line) }.onFailure { if (how.isEmpty()) Log.i("Kashi", "usage: $name: $it") }.getOrNull()?.takeIf { it >= 0 }?.also { how = name }
    }

    private companion object {
        fun both(rx: Long, tx: Long) = if (rx < 0 || tx < 0) -1 else rx + tx
        fun old(name: String, line: String) = TrafficStats::class.java.getMethod(name, String::class.java).invoke(null, line) as Long
        /** Every Android has had the first, and names it only since the twelfth; the older ones let everybody read the second. */
        val WAYS = listOf<Pair<String, (String) -> Long>>(
            "asked" to { l -> if (Build.VERSION.SDK_INT >= 31) both(TrafficStats.getRxBytes(l), TrafficStats.getTxBytes(l)) else both(old("getRxBytes", l), old("getTxBytes", l)) },
            "read" to { l -> File("/proc/net/dev").readLines().map { it.trim() }.first { it.startsWith("$l:") }.substringAfter(':').trim().split(Regex(" +")).let { both(it[0].toLong(), it[8].toLong()) } })
    }
}
