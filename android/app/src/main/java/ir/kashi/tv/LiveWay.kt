package ir.kashi.tv

import android.content.Context
import com.irnetfree.vpn.core.LocalProxyAuth
import com.irnetfree.vpn.core.Store
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import java.io.File
import java.io.IOException
import java.net.Authenticator
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.PasswordAuthentication
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import kotlin.concurrent.thread

/**
 * The live TV's way through the VPN. Android keeps all of Kashi's own traffic outside the tunnel, and the live
 * TV is a part of Kashi: without this a channel that is filtered would stay shut with the VPN on. So it goes in by
 * the VPN's own local door, whose password is another one with each connection.
 *
 * The VPN is in Kashi's process and the live TV in its own, so what the door is stands in a small file only Kashi
 * can read; no file: the VPN is off, or this app is to go around it.
 */
object LiveWay {
    const val PKG = "ir.kashi.live"

    class Door(val port: Int, val user: String, val pass: String) {
        override fun toString() = "$port $user $pass"
        companion object {
            fun of(line: String?): Door? = line?.trim()?.split(' ')?.takeIf { it.size == 3 }
                ?.let { (port, user, pass) -> port.toIntOrNull()?.takeIf { it in 1..65535 }?.let { Door(it, user, pass) } }
        }
    }

    private fun file(ctx: Context) = File(ctx.filesDir, "live-way")

    // ---- in Kashi's process

    /** Called every few seconds: the door may be another one with no change of the VPN's state. */
    fun tell(ctx: Context) {
        val now = door(ctx)?.toString()
        val f = file(ctx)
        if (now == runCatching { f.readText() }.getOrNull()) return
        if (now == null) { f.delete(); return }
        val next = File(ctx.filesDir, "live-way.new")
        next.writeText(now)
        next.renameTo(f)
    }

    private fun door(ctx: Context): Door? {
        if (VpnState.state.value != ConnState.CONNECTED) return null
        val port = LocalProxyAuth.activePort ?: return null
        val s = Kashi.onMain { Store.get(ctx).settings }
        if (Bypass.has(s.perAppMode, s.perApps, PKG)) return null
        val a = Authenticator.requestPasswordAuthentication("127.0.0.1", InetAddress.getByAddress("127.0.0.1", byteArrayOf(127, 0, 0, 1)), port, "SOCKS5", "", null) ?: return null
        return Door(port, a.userName, String(a.password))
    }

    // ---- in the live TV's

    fun take(ctx: Context) {
        val f = file(ctx)
        fun door() = Door.of(runCatching { f.readText() }.getOrNull())
        Authenticator.setDefault(Answer(::door))
        val ways = Ways(::door)
        ProxySelector.setDefault(ways)
        // Android puts its own back when the network changes, and the VPN's coming up is such a change
        thread(isDaemon = true, name = "live-way") {
            while (true) { Thread.sleep(1_000); if (ProxySelector.getDefault() !== ways) ProxySelector.setDefault(ways) }
        }
    }

    /** Through the VPN while there is a door, and then past it: a channel the far end cannot open may open from here. */
    class Ways(private val door: () -> Door?) : ProxySelector() {
        override fun select(uri: URI?): List<Proxy> {
            // a plain socket asks too ("socket://"), the one to the door among them
            val web = uri?.scheme?.lowercase().let { it == "http" || it == "https" } && uri?.host != "localhost" && uri?.host != "127.0.0.1"
            val d = (if (web) door() else null) ?: return listOf(Proxy.NO_PROXY)
            return listOf(Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", d.port)), Proxy.NO_PROXY)
        }
        override fun connectFailed(uri: URI?, sa: SocketAddress?, e: IOException?) {}
    }

    /** The door's password, for the door alone. */
    class Answer(private val door: () -> Door?) : Authenticator() {
        override fun getPasswordAuthentication(): PasswordAuthentication? {
            if (requestingProtocol?.startsWith("SOCKS", ignoreCase = true) != true || requestingSite?.isLoopbackAddress != true) return null
            return door()?.takeIf { it.port == requestingPort }?.let { PasswordAuthentication(it.user, it.pass.toCharArray()) }
        }
    }
}
