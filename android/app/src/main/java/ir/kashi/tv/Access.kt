package ir.kashi.tv

import android.Manifest
import android.app.AppOpsManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/** What Kashi may do on this box, as Android says it this very moment (docs/api.md), and what was given once put back after a start. */
class Access(private val ctx: Context, private val parts: Kashi.Parts, private val prefs: SharedPreferences) {
    private class One(val id: String, val ok: Boolean, val ask: () -> Boolean)

    private fun all(wish: HomeKeeper.Wish): List<One> = listOfNotNull(
        One("keys", RemoteKeys.live != null) { has("keys") },
        One("arrows", parts.shell.up) { false }.takeIf { !RemoteKeys.REAL_KEYS },
        One("home", wish == HomeKeeper.Wish.NOTHING) { wish != HomeKeeper.Wish.OVER || has("over") },
        One("over", parts.box.mayOpen()) { has("over") },
        One("now", NowListener.given(ctx)) { has("now") }.takeIf { NowListener.can(ctx) },
        One("files", parts.cinema.places.may()) { Build.VERSION.SDK_INT < 30 || has("files") },
        One("install", ctx.packageManager.canRequestPackageInstalls()) { has("install") },
        One("vpn", vpn(ctx)) { true },
        One("wifi", parts.wifi.may()) { false }.takeIf { parts.wifi.there },
        One("stay", ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName)) { false })

    /** For each time a phone asks how it is: no look at the TV's pages. */
    fun missing(wish: HomeKeeper.Wish): Int = all(wish).count { !it.ok }

    fun json(): JSONObject = JSONObject().put("dev", on(Settings.Global.DEVELOPMENT_SETTINGS_ENABLED)).put("usb", on(Settings.Global.ADB_ENABLED)).put("adb", parts.shell.how)
        .put("list", JSONArray(all(parts.box.wish()).map { JSONObject().put("id", it.id).put("ok", it.ok).put("ask", it.ask()) }))

    private fun on(setting: String) = Settings.Global.getInt(ctx.contentResolver, setting, 0) != 0

    /** The page of the TV's settings where this is given. */
    fun page(what: String): Intent {
        /** Kashi's own line of it, where the TV has a page for one app alone. */
        fun mine(page: String) = Intent(page, Uri.parse("package:${ctx.packageName}")).let { if (ctx.packageManager.resolveActivity(it, 0) != null) it else Intent(page) }
        return when (what) {
            "keys" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            "over" -> mine(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
            "now" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            "files" -> mine(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)         // the last one that AndroidBox.askForFiles tries
            "install" -> mine(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
            "dev" -> Intent(Settings.ACTION_DEVICE_INFO_SETTINGS)
            else -> Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
        }
    }

    private fun has(what: String): Boolean = ctx.packageManager.resolveActivity(page(what), 0).let { it != null && !empty(it.activityInfo.name) }

    // ---- given once, and gone after a start

    /** Android lets Kashi change the settings that these are in. */
    val heals: Boolean get() = ctx.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    private val had = Had(prefs.getStringSet("had", null).orEmpty().toSet())
    /** What of that was gone when the box started, and is not back yet. */
    private var gone = emptySet<String>()
    private var end = 0L

    private fun given(): Set<String> = setOfNotNull(KEYS.takeIf { RemoteKeys.given(ctx) }, NOW.takeIf { NowListener.given(ctx) })

    /** Right after a start of the box or an update of Kashi, and never else. */
    @Synchronized fun started() {
        gone = had.all - given()
        end = SystemClock.elapsedRealtime() + 600_000
        if (gone.isEmpty()) return
        Log.i(TAG, "gone after the start: $gone")
        if (heals) {
            if (KEYS in gone) add(Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES, ComponentName(ctx, RemoteKeys::class.java))
            if (NOW in gone && Build.VERSION.SDK_INT < 27) add(NowListener.SETTING, NowListener.me(ctx))
        }
        gone = gone - given()
    }

    /** Called every few seconds. What was gone at the start may have to wait for the box's ADB, which some have only after a while. */
    @Synchronized fun keep() {
        val given = given()
        if (had.look(given, SystemClock.elapsedRealtime())) prefs.edit().putStringSet("had", had.all).apply()
        gone = if (SystemClock.elapsedRealtime() > end) emptySet() else gone - given
        // from Android 8.1 on no setting gives the listener, only the shell user does; below 13 that line is taken up by ControlService
        if (NOW in gone && Build.VERSION.SDK_INT >= 27 && (RemoteKeys.REAL_KEYS || parts.shell.up)) {
            parts.shell.output("cmd notification allow_listener ${NowListener.me(ctx).flattenToString()}", 8)
            gone = gone - given()
        }
    }

    private fun add(setting: String, service: ComponentName) {
        val r = ctx.contentResolver
        runCatching { Settings.Secure.putString(r, setting, joined(Settings.Secure.getString(r, setting), service.flattenToString())) }.onFailure { Log.w(TAG, setting, it) }
    }

    companion object {
        private const val TAG = "Access"
        private const val KEYS = "keys"
        private const val NOW = "now"

        /**
         * Kashi's VPN may come on without a question. VpnService.prepare says so as well, but once that is given it ends the VPN of
         * another app by saying it: that one is only for the moment in which Kashi's own is about to come on (AndroidBox.connect).
         */
        fun vpn(ctx: Context): Boolean = runCatching { ctx.getSystemService(AppOpsManager::class.java).checkOpNoThrow("android:activate_vpn", Process.myUid(), ctx.packageName) == AppOpsManager.MODE_ALLOWED }
            .getOrElse { VpnService.prepare(ctx) == null }

        /** Android's own list of such services with [one] in it; what others have there stays. */
        fun joined(all: String?, one: String): String = if (all.isNullOrBlank() || all == "null") one else if (one in all.split(':')) all else "$all:$one"

        /** A TV's settings may take a page up with an empty one, which nobody would see. */
        fun empty(activity: String): Boolean = "Stub" in activity
    }
}

/**
 * What was given at some time: nothing else is ever put back. Whoever turns one of them off while the box runs means it, and once
 * it has stayed off for a minute it is forgotten; what was gone already when Kashi came up was taken by no one who could be asked.
 */
class Had(all: Set<String>) {
    var all = all; private set
    private val seen = HashSet<String>()
    private val off = HashMap<String, Long>()

    /** True: it is not the same any more. */
    fun look(given: Set<String>, now: Long): Boolean {
        val before = all
        all = all + given; seen += given; off.keys.removeAll(given)
        for (k in seen - given) if (now - off.getOrPut(k) { now } >= MEANT_MS) { all = all - k; seen -= k; off -= k }
        return all != before
    }

    companion object { const val MEANT_MS = 60_000L }
}
