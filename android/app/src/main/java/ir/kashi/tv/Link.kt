package ir.kashi.tv

import android.content.Context
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URL
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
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

    @Volatile private var program: Process? = null
    private val calls = ConcurrentHashMap<String, CompletableFuture<List<String>>>()

    /**
     * A phone that is not at home is about to open the "line" of this name: where it may knock, or null.
     * "via": where the relay takes datagrams; or "at": how the phone looks from outside (link/main.go).
     */
    fun call(q: JSONObject): List<String>? {
        val p = program ?: return null; val line = q.getString("line")
        val said = CompletableFuture<List<String>>()
        if (calls.putIfAbsent(line, said) != null) return null
        return try {
            say(p, q.toString())
            said.get(5, TimeUnit.SECONDS).ifEmpty { null }
        } catch (e: Exception) { null } finally { calls.remove(line) }
    }

    private fun say(p: Process, line: String) = synchronized(calls) { p.outputStream.write("$line\n".toByteArray()); p.outputStream.flush() }

    private fun hear(o: JSONObject) {
        if (!o.has("line")) { print = o.getString("print"); return }
        val at = o.getJSONArray("at")
        calls[o.getString("line")]?.complete((0 until at.length()).map(at::getString))
    }

    /** Runs it until it ends. */
    fun run() {
        val p = ProcessBuilder("${ctx.applicationInfo.nativeLibraryDir}/libkashilink.so", "-listen", ":$PORT",
            "-http", "http://127.0.0.1:${Kashi.PORT}", "-key", File(ctx.filesDir, "link.pem").path).redirectErrorStream(true).start()
        try {
            program = p
            thread(name = "link") {
                runCatching {
                    p.inputStream.bufferedReader().forEachLine { l -> if (l.startsWith("{")) hear(JSONObject(l)) else Log.i(TAG, l) }
                }
            }
            var told: String? = null
            while (p.isAlive) {
                val now = homeAddress()
                if (now != null && now != told) { say(p, now); told = now }
                Thread.sleep(Beat.wait(SystemClock.elapsedRealtime(), 3_000))
            }
            Log.w(TAG, "ended: ${p.exitValue()}")
        } finally { program = null; p.destroy() }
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
        /** The net of a SIM card: no phone comes to the box by that. */
        private val MOBILE = Regex("^(v4-)?(rmnet|ccmni|pdp|wwan|radio)")

        /** All of them, that one first: with both a cable and Wi-Fi the box has two. */
        fun homeAddresses(): List<String> = runCatching {
            NetworkInterface.getNetworkInterfaces().toList()
                .filter { it.isUp && !it.isLoopback && !it.isPointToPoint && !it.name.startsWith("tun") && !MOBILE.containsMatchIn(it.name) }
                .sortedBy { if (it.name.startsWith("eth")) 0 else if (it.name.startsWith("wlan")) 1 else 2 }
                .flatMap { it.inetAddresses.toList() }
                .filter { it is Inet4Address && it.isSiteLocalAddress }.mapNotNull { it.hostAddress }
        }.getOrDefault(emptyList())
    }
}
