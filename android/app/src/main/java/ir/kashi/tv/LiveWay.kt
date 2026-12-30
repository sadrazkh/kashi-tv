package ir.kashi.tv

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.irnetfree.vpn.core.LocalProxyAuth
import com.irnetfree.vpn.core.Store
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import java.io.File
import java.net.Authenticator
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.PasswordAuthentication
import java.net.Proxy
import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler
import java.net.URLStreamHandlerFactory

/**
 * The live TV's way through the VPN. Android keeps all of Kashi's own traffic outside the tunnel, and the live
 * TV is a part of Kashi: without this a channel that is filtered would stay shut with the VPN on. So it goes in by
 * the VPN's own local door, whose password is another one with each connection. Kashi Film goes the same way.
 *
 * The VPN is in Kashi's process and each of the two in its own, so what the door is stands in a small file only Kashi
 * can read, one for each; no file: the VPN is off, or this app is to go around it. While the VPN comes up, or puts itself
 * right, there is no door for some seconds; a channel opened just then waits for it, and does not go past it.
 */
object LiveWay {
    const val PKG = "ir.kashi.live"
    const val WAIT = "wait"
    /** Nothing answers there: a channel asked for while the VPN does not come up stays shut. */
    const val SHUT = 9

    class Door(val port: Int, val user: String, val pass: String) {
        override fun toString() = "$port $user $pass"
        companion object {
            fun of(line: String?): Door? = line?.trim()?.split(' ')?.takeIf { it.size == 3 }
                ?.let { (port, user, pass) -> port.toIntOrNull()?.takeIf { it in 1..65535 }?.let { Door(it, user, pass) } }
        }
    }

    private val FILES = mapOf(PKG to "live-way", FilmApp.PKG to "film-way")
    private fun file(ctx: Context, pkg: String) = File(ctx.filesDir, FILES.getValue(pkg))

    // ---- in Kashi's process

    /** Called when the VPN's state changes and every few seconds: the door may be another one with no such change. */
    fun tell(ctx: Context) { for (pkg in FILES.keys) tell(ctx, pkg) }

    private fun tell(ctx: Context, pkg: String) {
        val now = now(ctx, pkg)
        val f = file(ctx, pkg)
        if (now == runCatching { f.readText() }.getOrNull()) return
        if (now == null) { f.delete(); return }
        val next = File(f.path + ".new")
        next.writeText(now)
        next.renameTo(f)
    }

    /** This part, by default the live TV, was last told to go by the VPN. */
    fun told(ctx: Context, pkg: String = PKG): Boolean = file(ctx, pkg).exists()

    fun now(ctx: Context, pkg: String): String? {
        val state = VpnState.state.value
        if (state == ConnState.DISCONNECTED) return null
        val s = Kashi.onMain { Store.get(ctx).settings }
        return if (Bypass.has(s.perAppMode, s.perApps, pkg)) null else own(ctx)
    }

    /** The same for what this process asks for itself; it is no app one would send around the VPN. */
    fun own(ctx: Context): String? = now(VpnState.state.value, door()) { stands(ctx) }

    /**
     * What the live TV is told. [door] is shut while the VPN puts itself right, and that begins before its [state] says
     * so. One that failed may keep the other apps in: then its tunnel [stands], carrying nothing.
     */
    fun now(state: ConnState, door: Door?, stands: () -> Boolean): String? = when (state) {
        ConnState.DISCONNECTED -> null
        ConnState.CONNECTED -> door?.toString() ?: WAIT
        ConnState.CONNECTING -> WAIT
        ConnState.ERROR -> if (stands()) WAIT else null
    }

    @Suppress("DEPRECATION")
    private fun stands(ctx: Context): Boolean = ctx.getSystemService(ConnectivityManager::class.java).let { cm ->
        cm.allNetworks.any { cm.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true }
    }

    private fun door(): Door? {
        val port = LocalProxyAuth.activePort ?: return null
        val a = Authenticator.requestPasswordAuthentication("127.0.0.1", InetAddress.getByAddress("127.0.0.1", byteArrayOf(127, 0, 0, 1)), port, "SOCKS5", "", null) ?: return null
        return Door(port, a.userName, String(a.password))
    }

    // ---- in the live TV's, and the film app's

    /** Once in the process, before anything of it asks for an address. */
    fun take(ctx: Context, pkg: String) {
        val f = file(ctx, pkg)
        fun line() = runCatching { f.readText() }.getOrNull()
        Authenticator.setDefault(Answer { Door.of(line()) })
        URL.setURLStreamHandlerFactory(Through(Ways(::line)))
    }

    /** Through the VPN alone while it is on, as every other app of the box: past it only where this app was told to go. */
    class Ways(private val line: () -> String?, private val patience: Long = 12_000) {
        fun of(url: URL): Proxy {
            if (url.host == "localhost" || url.host == "127.0.0.1") return Proxy.NO_PROXY
            val now = settled() ?: return Proxy.NO_PROXY
            return Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", Door.of(now)?.port ?: SHUT))
        }
        /** The line, waited for while it says so. Asked where a connection is made, never on the main thread. */
        private fun settled(): String? {
            val end = System.nanoTime() + patience * 1_000_000
            var now = line()
            while (now == WAIT && System.nanoTime() < end) {
                try { Thread.sleep(150) } catch (e: InterruptedException) { Thread.currentThread().interrupt(); break }
                now = line()
            }
            return now
        }
    }

    /**
     * Android's own connections, each told its way. A ProxySelector would not do: where the way it names does not get
     * through, Android goes past it without a word (resetNextProxy in its OkHttp's RouteSelector).
     */
    class Through(private val ways: Ways) : URLStreamHandlerFactory {
        // from before this is asked about new addresses: what is made out of these two is opened by Android itself
        private val own = listOf(URL("http://localhost/"), URL("https://localhost/")).associateBy { it.protocol }

        override fun createURLStreamHandler(protocol: String): URLStreamHandler? {
            val base = own[protocol.lowercase()] ?: return null
            return object : URLStreamHandler() {
                override fun openConnection(u: URL): URLConnection = openConnection(u, ways.of(u))
                override fun openConnection(u: URL, p: Proxy): URLConnection = URL(base, u.toExternalForm()).openConnection(p)
                override fun getDefaultPort() = base.defaultPort
            }
        }
    }

    /** The door's password, for the door alone. */
    class Answer(private val door: () -> Door?) : Authenticator() {
        override fun getPasswordAuthentication(): PasswordAuthentication? {
            if (requestingProtocol?.startsWith("SOCKS", ignoreCase = true) != true || requestingSite?.isLoopbackAddress != true) return null
            return door()?.takeIf { it.port == requestingPort }?.let { PasswordAuthentication(it.user, it.pass.toCharArray()) }
        }
    }
}
