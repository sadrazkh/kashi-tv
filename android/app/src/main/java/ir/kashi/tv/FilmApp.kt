package ir.kashi.tv

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Process
import android.util.Log
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Kashi Film (kashi-vod): the films, series and channels of somebody's server, for those who have an account there. It is built in as
 * the live TV is (android/film), with a process of its own; but its repository is closed and Kashi is made without it as well,
 * so nothing of it is named in this code by its class. Until a phone has given the address of a server it is not there for anybody.
 */
class FilmApp(private val ctx: Context) {
    // read by the film app's own process too (Handed.kt): what is written here is written before that one is ended
    private val prefs = ctx.getSharedPreferences("film", Context.MODE_PRIVATE)
    private val screen = ComponentName(ctx, "$PKG.MainActivity")

    val url: String? get() = prefs.getString("url", null)
    /** It is in this APK and has its address. */
    val given: Boolean get() = BUILT && url != null
    val icon: Int get() = ctx.resources.getIdentifier("vod_icon", "drawable", ctx.packageName)
    val intent: Intent get() = Intent().setComponent(screen)

    /** For the phones; null: this Kashi was made without it. */
    fun json(): JSONObject? = if (BUILT) JSONObject().put("url", url ?: "") else null

    /** At Kashi's start: a backup may have brought an address, and an update another kind of APK. */
    fun settle() {
        if (BUILT) runCatching { show(url != null) }.onFailure { Log.w("Kashi", "film", it) }
        // taken away, and the box lost its power before the account went too
        if (BUILT && url == null && ctx.getSharedPreferences("vod_handed", Context.MODE_PRIVATE).getString("url", null) != null) thread { synchronized(this) { if (url == null) hand() } }
    }

    /** Up to 20 seconds. An empty address takes it away, with the account. What is in the way, or null. */
    @Synchronized fun at(text: String): String? {
        if (!BUILT) return tx("این کاشی بدون کاشی فیلم ساخته شده", "This Kashi was made without Kashi Film")
        if (text.isEmpty()) { keep(null); return null }
        val url = address(text, ctx.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) ?: return tx("نشانی باید مثل https://film.example.com باشد", "The address has to look like https://film.example.com")
        // the same one again is no reason to sign anybody out, or to end what is on
        if (url == this.url) return null
        when (runCatching { answers(url) }.onFailure { Log.i("Kashi", "film: ${it.javaClass.simpleName}") }.getOrNull()) {
            true -> keep(url)
            false -> return tx("پشت این نشانی کاشی فیلم نیست", "There is no Kashi Film at this address")
            null -> return tx("تلویزیون به این نشانی نرسید. نشانی و اینترنت باکس را نگاه کن.", "The TV could not reach this address. Check the address and the box’s internet.")
        }
        return null
    }

    private fun keep(url: String?) {
        prefs.edit().apply { if (url == null) remove("url") else putString("url", url) }.commit()
        show(url != null)
        hand()
    }

    /**
     * The film app looks for the address when its process begins (Handed.kt), and signs out of the server before it. That must not wait for
     * somebody to open it: whoever takes the address away wants the account gone from this TV. Its process is there for a moment only.
     */
    private fun hand() {
        for (i in 1..3) {
            end()
            // until Android knows of its end, it would ask the one that is gone
            for (n in 1..40) if (mine().isEmpty()) break else Thread.sleep(50)
            // unstable: with a stable one, the end of that process would be Kashi's too
            val heard = runCatching {
                val c = ctx.contentResolver.acquireUnstableContentProviderClient("${ctx.packageName}.$PART") ?: return@runCatching false
                try { c.call("", null, null).let { it != null && it.getString("url") == url } } finally { @Suppress("DEPRECATION") c.release() }
            }.onFailure { Log.w("Kashi", "film: ${it.javaClass.simpleName}") }.getOrDefault(false)
            if (heard) break
        }
        end()
    }

    private fun show(on: Boolean) {
        val to = if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        if (ctx.packageManager.getComponentEnabledSetting(screen) != to) ctx.packageManager.setComponentEnabledSetting(screen, to, PackageManager.DONT_KILL_APP)
    }

    /** What every such server says of itself. The way there is the one the film app will go: by the VPN while it is on. */
    private fun answers(url: String): Boolean {
        val at = URL("$url/healthz")
        val c = at.openConnection(LiveWay.Ways({ LiveWay.now(ctx, PKG) }).of(at)) as HttpURLConnection
        try {
            c.connectTimeout = 8_000; c.readTimeout = 8_000; c.instanceFollowRedirects = false
            if (c.responseCode >= 500) throw IOException("${c.responseCode}")
            if (c.responseCode != 200) return false
            val b = ByteArray(200); var n = 0
            c.inputStream.use { while (n < b.size) { val r = it.read(b, n, b.size - n); if (r < 0) break; n += r } }
            return runCatching { JSONObject(String(b, 0, n)).optBoolean("ok") }.getOrDefault(false)
        } finally { c.disconnect() }
    }

    private fun mine() = ctx.getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty().filter { it.uid == Process.myUid() && it.processName.endsWith(":$PART") }
    /** Its screen is the one on the TV. */
    fun front(): Boolean = given && HomeActivity.live == null && mine().any { it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND }
    fun end() = mine().forEach { Process.killProcess(it.pid) }

    companion object {
        const val PKG = "ir.kashi.vod"
        /** Its process, as android/film's manifest names it. */
        const val PART = "film"
        /** The name its player gives to its media session. */
        const val SESSION = "KashiVod"
        val BUILT = BuildConfig.FILM_VERSION.isNotEmpty()

        /** The server alone, as the film app keeps it; null: that is no address. [plain]: a developer's own machine may answer without a lock. */
        fun address(text: String, plain: Boolean = false): String? {
            val m = Regex("^(?:(https?)://)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(:\\d{1,5})?(?:[/?#]\\S*)?$").find(text.trim().lowercase()) ?: return null
            val (how, host, port) = m.destructured
            if (how == "http" && !plain || !plain && '.' !in host) return null
            return "${how.ifEmpty { "https" }}://$host$port"
        }
    }
}
