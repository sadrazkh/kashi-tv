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
 * can read; no file: the VPN is off, or this app is to go around it. While the VPN comes up, or puts itself
 * right, there is no door for some seconds; a channel opened just then waits for it, and does not go past it.
 */
object LiveWay {
    const val PKG = "ir.kashi.live"
    const val WAIT = "wait"

    class Door(val port: Int, val user: String, val pass: String) {
        override fun toString() = "$port $user $pass"
        companion object {
            fun of(line: String?): Door? = line?.trim()?.split(' ')?.takeIf { it.size == 3 }
                ?.let { (port, user, pass) -> port.toIntOrNull()?.takeIf { it in 1..65535 }?.let { Door(it, user, pass) } }
        }
    }

    private fun file(ctx: Context) = File(ctx.filesDir, "live-way")

    // ---- in Kashi's process

    /** Called when the VPN's state changes and every few seconds: the door may be another one with no such change. */
    fun tell(ctx: Context) {
        val now = now(ctx)
        val f = file(ctx)
        if (now == runCatching { f.readText() }.getOrNull()) return
        if (now == null) { f.delete(); return }
        val next = File(ctx.filesDir, "live-way.new")
        next.writeText(now)
        next.renameTo(f)
    }

    private fun now(ctx: Context): String? {
        val state = VpnState.state.value
        if (state != ConnState.CONNECTED && state != ConnState.CONNECTING) return null
        val s = Kashi.onMain { Store.get(ctx).settings }
        if (Bypass.has(s.perAppMode, s.perApps, PKG)) return null
        return if (state == ConnState.CONNECTING) WAIT else door()?.toString()
    }

    private fun door(): Door? {
        val port = LocalProxyAuth.activePort ?: return null
        val a = Authenticator.requestPasswordAuthentication("127.0.0.1", InetAddress.getByAddress("127.0.0.1", byteArrayOf(127, 0, 0, 1)), port, "SOCKS5", "", null) ?: return null
        return Door(port, a.userName, String(a.password))
    }

    // ---- in the live TV's

    fun take(ctx: Context) {
        val f = file(ctx)
        fun line() = runCatching { f.readText() }.getOrNull()
        Authenticator.setDefault(Answer { Door.of(line()) })
        val ways = Ways(::line)
        ProxySelector.setDefault(ways)
        // Android puts its own back when the network changes, and the VPN's coming up is such a change
        thread(isDaemon = true, name = "live-way") {
            while (true) { Thread.sleep(1_000); if (ProxySelector.getDefault() !== ways) ProxySelector.setDefault(ways) }
        }
    }

    /** Through the VPN alone while there is a door, as every other app of the box: past it only where this app was told to go. */
    class Ways(private val line: () -> String?, private val patience: Long = 12_000) : ProxySelector() {
        override fun select(uri: URI?): List<Proxy> {
            // a plain socket asks too ("socket://"), the one to the door among them
            val web = uri?.scheme?.lowercase().let { it == "http" || it == "https" } && uri?.host != "localhost" && uri?.host != "127.0.0.1"
            val d = (if (web) door() else null) ?: return listOf(Proxy.NO_PROXY)
            return listOf(Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", d.port)))
        }
        /** Never asked on the main thread: Android allows no connection there. */
        private fun door(): Door? {
            val end = System.nanoTime() + patience * 1_000_000
            var now = line()
            while (now == WAIT && System.nanoTime() < end) {
                try { Thread.sleep(150) } catch (e: InterruptedException) { Thread.currentThread().interrupt(); break }
                now = line()
            }
            return Door.of(now)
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
