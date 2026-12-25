package ir.kashi.tv

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URL
import kotlin.concurrent.thread

/**
 * The box's end of the straight line from a phone's app: link/, a program of its own in this APK. The
 * app is a page on https (web/app), which can reach a box on the home network by WebRTC only.
 */
class Link(private val ctx: Context) {
    /** What the phones know this box by; null until the program runs. */
    @Volatile var print: String? = null
        private set
    /** The app's page can be reached on this home's internet. */
    @Volatile var site = false
        private set

    /** Runs it until it ends. */
    fun run() {
        val p = ProcessBuilder("${ctx.applicationInfo.nativeLibraryDir}/libkashilink.so", "-listen", ":$PORT",
            "-http", "http://127.0.0.1:${Kashi.PORT}", "-key", File(ctx.filesDir, "link.pem").path).redirectErrorStream(true).start()
        try {
            thread(name = "link") {
                runCatching {
                    p.inputStream.bufferedReader().forEachLine { l -> if (l.startsWith("{")) print = JSONObject(l).getString("print") else Log.i(TAG, l) }
                }
            }
            var told: String? = null
            while (p.isAlive) {
                val now = homeAddress()
                if (now != null && now != told) { p.outputStream.write("$now\n".toByteArray()); p.outputStream.flush(); told = now }
                Thread.sleep(3_000)
            }
            Log.w(TAG, "ended: ${p.exitValue()}")
        } finally { p.destroy() }
    }

    fun lookForSite() {
        site = runCatching {
            val c = URL(SITE + "manifest.json").openConnection() as HttpURLConnection
            c.connectTimeout = 8_000; c.readTimeout = 8_000; c.instanceFollowRedirects = false; c.useCaches = false
            c.responseCode == 200 && JSONObject(c.inputStream.use { it.readBytes() }.toString(Charsets.UTF_8)).has("name")
        }.getOrDefault(false)
    }

    /** What the app needs to know this box: its address now, and its certificate. */
    fun here(): String? = print?.let { p -> homeAddress()?.let { "$it-$p" } }

    companion object {
        private const val TAG = "Link"
        const val PORT = 8766
        const val SITE = "https://sadrazkh.github.io/kashi-tv/"

        /** The address the phones reach this box at: its Wi-Fi's or cable's, never the VPN's own. */
        fun homeAddress(): String? = homeAddresses().firstOrNull()

        /** All of them, that one first: with both a cable and Wi-Fi the box has two. */
        fun homeAddresses(): List<String> = runCatching {
            NetworkInterface.getNetworkInterfaces().toList()
                .filter { it.isUp && !it.isLoopback && !it.isPointToPoint && !it.name.startsWith("tun") }
                .sortedBy { if (it.name.startsWith("eth")) 0 else if (it.name.startsWith("wlan")) 1 else 2 }
                .flatMap { it.inetAddresses.toList() }
                .filter { it is Inet4Address && it.isSiteLocalAddress }.mapNotNull { it.hostAddress }
        }.getOrDefault(emptyList())
    }
}
