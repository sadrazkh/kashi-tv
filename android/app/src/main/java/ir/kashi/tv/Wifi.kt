package ir.kashi.tv

import android.annotation.SuppressLint
import android.content.AttributionSource
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ApplicationInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.SupplicantState
import android.net.wifi.WifiConfiguration
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * The box's Wi-Fi, set from a phone. Android 10 closed it to apps, but not to the shell user: there
 * [WifiShell] does it, through the box's own ADB. Up to Android 9 the app may do the same itself.
 */
class Wifi(private val ctx: Context, private val shell: ShellKeys) {
    private val wm: WifiManager? = ctx.applicationContext.getSystemService(WifiManager::class.java)
    private val cm: ConnectivityManager = ctx.getSystemService(ConnectivityManager::class.java)
    /** A Wi-Fi beside a cable that is not asked for is let go of: see [join]. */
    private var held: ConnectivityManager.NetworkCallback? = null

    @Synchronized fun json(): JSONObject {
        val a = ask(JSONObject(), 13)
        val nets = a?.optJSONArray("nets") ?: JSONArray()
        return JSONObject().put("on", wm?.isWifiEnabled == true).put("ssid", a?.optString("ssid") ?: "").put("wired", wired())
            // nothing to be seen: the scan has no permission here, or failed
            .put("can", if (a == null) "" else if (nets.length() > 0) "list" else "name").put("nets", nets)
    }

    /** On a cable. */
    @Suppress("DEPRECATION")
    fun wired(): Boolean = cm.allNetworks.any { n ->
        val c = cm.getNetworkCapabilities(n)
        c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
    }

    /** Null when the box is on it, else what is in the way. */
    @Synchronized fun join(ssid: String, pass: String): String? {
        if (!WifiNets.fits(ssid, pass)) return "این اسم یا رمز برای وای‌فای درست نیست"
        // beside a cable too it stays up then: the phones learn the box's address on it before the cable is pulled out
        val before = held
        if (before == null) held = object : ConnectivityManager.NetworkCallback() {}.also { c ->
            runCatching { cm.requestNetwork(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), c) }
                .onFailure { Log.w(TAG, "hold", it) }
        }
        val a = ask(JSONObject().put("ssid", ssid).put("pass", pass), 37)
        val no = if (a == null) "این باکس نمی‌گذارد. از تنظیمات خود تلویزیون وصلش کن." else if (a.isNull("error")) null else a.optString("error")
        if (no != null && before == null) { held?.let { c -> runCatching { cm.unregisterNetworkCallback(c) } }; held = null }
        return no
    }

    /** Null: nobody Kashi can be here may touch the Wi-Fi, or it failed. */
    private fun ask(q: JSONObject, seconds: Long): JSONObject? {
        val own = wm ?: return null
        // where both may, the shell user: it needs no location permission, and may change what was set on the TV too
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.P || Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && shell.output("true", 5) != null) {
            val said = shell.output("CLASSPATH=${ctx.applicationInfo.sourceDir} exec app_process / ${WifiShell::class.java.name}", seconds, q.toString()) ?: return null
            return said.lines().lastOrNull { it.startsWith("{") }?.let { JSONObject(it) }
        }
        return runCatching { WifiHands(own).answer(q) }.onFailure { Log.w(TAG, "own", it) }.getOrNull()
    }

    private companion object { const val TAG = "Wifi" }
}

/** What Android tells of the nets around, read. */
internal object WifiNets {
    class Seen(val ssid: String, val caps: String, val dbm: Int)

    /** A name has 32 bytes at most, and neither has a control character in it. */
    fun fits(ssid: String, pass: String) = ssid.toByteArray().size in 1..32 && (ssid + pass).none { it.isISOControl() }

    /**
     * How a net is locked, one of [WifiConfiguration]'s SECURITY_TYPE_…; null: with more than a password, or as none is any more.
     * [caps] is made by InformationElementUtil.generateCapabilitiesString: "[WPA2-PSK-CCMP][RSN-PSK+SAE-CCMP][ESS]".
     */
    @Suppress("DEPRECATION")
    fun kind(caps: String): Int? = when {
        "WAPI" in caps -> null
        "PSK" in caps -> WifiConfiguration.SECURITY_TYPE_PSK    // WPA3 beside it: from Android 12 on the box takes that by itself
        "SAE" in caps -> WifiConfiguration.SECURITY_TYPE_SAE
        "OWE_TRANSITION" in caps -> WifiConfiguration.SECURITY_TYPE_OPEN
        "OWE" in caps -> WifiConfiguration.SECURITY_TYPE_OWE
        listOf("WPA", "RSN", "WEP", "OSEN").any { it in caps } -> null
        else -> WifiConfiguration.SECURITY_TYPE_OPEN
    }

    @Suppress("DEPRECATION")
    fun locked(kind: Int?) = kind == WifiConfiguration.SECURITY_TYPE_PSK || kind == WifiConfiguration.SECURITY_TYPE_SAE

    /** 0 to 4, as WifiManager.calculateSignalLevel(dbm, 5) has it. */
    fun level(dbm: Int) = ((dbm + 100) * 4 / 45).coerceIn(0, 4)

    /** Each net once, the strongest first. [known]: names the box has a password for, or (false) that need none. */
    fun list(seen: List<Seen>, known: Set<Pair<String, Boolean>>): JSONArray = JSONArray(seen
        // a hidden one has no name; and one that is not in UTF-8 cannot be asked for by what is shown of it
        .filter { fits(it.ssid, "") && it.ssid != "<unknown ssid>" && '\uFFFD' !in it.ssid && kind(it.caps) != null }
        .sortedByDescending { it.dbm }.distinctBy { it.ssid }
        .map { n -> val lock = locked(kind(n.caps)); JSONObject().put("ssid", n.ssid).put("level", level(n.dbm)).put("lock", lock).put("known", n.ssid to lock in known) })

    /** WifiInfo and WifiConfiguration put a name in quotes; without them it is something else. */
    fun name(quoted: String?): String = if (quoted != null && quoted.length > 2 && quoted.startsWith('"') && quoted.endsWith('"')) quoted.substring(1, quoted.length - 1) else ""

    /** As WifiConfiguration takes a password. There is no Persian digit in any, only on the keyboard it was written with. */
    fun key(pass: String): String {
        val p = pass.map { c -> if (c.isDigit()) '0' + Character.digit(c, 10) else c }.joinToString("")
        return if (Regex("[0-9a-fA-F]{64}").matches(p)) p else "\"$p\""
    }
}

/** The work itself, for whoever may do it: the app, or the shell user in [WifiShell]. */
@Suppress("DEPRECATION")
@SuppressLint("MissingPermission")
internal class WifiHands(private val wm: WifiManager) {
    private val began = SystemClock.elapsedRealtime()

    fun answer(q: JSONObject): JSONObject {
        val ssid = q.optString("ssid")
        return if (ssid.isEmpty()) list() else JSONObject().put("error", join(ssid, q.optString("pass")) ?: JSONObject.NULL)
    }

    /** One who asks for the nets wants the Wi-Fi: it is turned on for that, too. */
    private fun list(): JSONObject {
        if (on()) scan(5_000)
        return JSONObject().put("ssid", here()).put("nets", WifiNets.list(seen(), saved().map { WifiNets.name(it.SSID) to locked(it) }.toSet()))
    }

    private fun join(ssid: String, pass: String): String? {
        if (!on()) return "وای‌فای این باکس روشن نشد"
        val was = here()
        if (was == ssid) return null
        if (seen().none { it.ssid == ssid }) scan(5_000)
        val there = seen().filter { it.ssid == ssid }.maxByOrNull { it.dbm }
        val kind = when {
            there != null -> WifiNets.kind(there.caps) ?: return OTHER
            // not seen: a hidden one, or this box may not look around
            pass.isEmpty() -> WifiConfiguration.SECURITY_TYPE_OPEN
            else -> WifiConfiguration.SECURITY_TYPE_PSK
        }
        val lock = WifiNets.locked(kind)
        val old = saved().firstOrNull { WifiNets.name(it.SSID) == ssid && (there == null || locked(it) == lock) }
        val asItIs = old != null && (!lock || pass.isEmpty())
        val id = if (old != null && asItIs) old.networkId else {
            if (lock && pass.isEmpty()) return "رمز این وای‌فای را هم بنویس"
            if (lock && pass.length < 8) return "رمز وای‌فای دست‌کم ۸ حرف است"
            // one that was set on the TV is not the app's to change (Android 9 and older): then with the password it has
            wm.addNetwork(net(ssid, kind, pass, hidden = there == null)).takeIf { it >= 0 } ?: old?.networkId ?: return OTHER
        }
        val before = if (was.isEmpty()) -1 else wm.connectionInfo.networkId
        wm.enableNetwork(id, true)
        val from = SystemClock.elapsedRealtime()
        var refused = false
        until(24_000 - (from - began)) {
            // Android marks one so after a wrong password; for a moment one that is new is marked so too
            refused = SystemClock.elapsedRealtime() - from > 2_000 && saved().any { it.networkId == id && it.status == WifiConfiguration.Status.DISABLED }
            refused || here() == ssid
        }
        if (here() == ssid) return null
        // forgotten, the phone asks for its password the next time
        if (!asItIs || refused) wm.removeNetwork(id)
        if (before >= 0 && before != id) { wm.enableNetwork(before, true); until(7_000) { here() == was } }
        return if (there == null && seen().isNotEmpty()) "این وای‌فای را پیدا نکردم. مودمش روشن و نزدیک است؟"
            else if (pass.isEmpty() && !lock) "مودم جواب نداد. یک بار دیگر بزن." else "رمز درست نبود، یا مودم جواب نداد"
    }

    private fun net(ssid: String, kind: Int, pass: String, hidden: Boolean) = WifiConfiguration().apply {
        SSID = "\"$ssid\""
        hiddenSSID = hidden
        val lock = WifiNets.locked(kind)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) setSecurityParams(kind)
        else allowedKeyManagement.set(if (lock) WifiConfiguration.KeyMgmt.WPA_PSK else WifiConfiguration.KeyMgmt.NONE)
        if (lock) preSharedKey = WifiNets.key(pass)
    }

    private fun on(): Boolean = wm.isWifiEnabled || wm.setWifiEnabled(true) && until(5_000) { wm.isWifiEnabled }

    /** The net the box is on and has an address in; empty: none. */
    private fun here(): String {
        val i = wm.connectionInfo ?: return ""
        if (i.supplicantState != SupplicantState.COMPLETED || i.ipAddress == 0) return ""
        // without the location permission Android 9 leaves the name out, but not the number
        return WifiNets.name(i.ssid).ifEmpty { WifiNets.name(saved().firstOrNull { it.networkId == i.networkId }?.SSID) }
    }

    private fun saved(): List<WifiConfiguration> = wm.configuredNetworks ?: emptyList()
    /** The password itself is told to nobody, only that there is one. */
    private fun locked(c: WifiConfiguration) = c.preSharedKey != null
    private fun seen(): List<WifiNets.Seen> = wm.scanResults.map { WifiNets.Seen(it.SSID ?: "", it.capabilities ?: "", it.level) }

    /** Looks around now, and waits until something new has come of it. */
    private fun scan(ms: Long) {
        val from = SystemClock.elapsedRealtime() * 1_000
        var asked = false
        until(ms) { asked = asked || wm.startScan(); wm.scanResults.any { it.timestamp >= from } }
    }

    private fun until(ms: Long, done: () -> Boolean): Boolean {
        val end = SystemClock.elapsedRealtime() + ms
        while (true) {
            if (done()) return true
            if (SystemClock.elapsedRealtime() >= end) return false
            Thread.sleep(300)
        }
    }

    private companion object { const val OTHER = "این وای‌فای با این راه وصل نمی‌شود. از تنظیمات خود تلویزیون وصلش کن." }
}

/**
 * Not part of the app: `app_process` runs it as the shell user, whom Android lets do with the Wi-Fi what
 * its settings do. `cmd wifi` would not do: from Android 13 on it joins a net for root only. It reads one
 * line, the question of [WifiHands.answer], and writes the answer; a password is in no command that way.
 */
@SuppressLint("PrivateApi", "DiscouragedPrivateApi")
object WifiShell {
    @JvmStatic fun main(args: Array<String>) {
        // what a framework class prints must not come before the answer
        val out = System.out
        System.setOut(System.err)
        val q = runCatching { JSONObject(readLine() ?: "") }.getOrNull() ?: return
        // a line of ADB on which nothing is said for eight seconds is given up (ShellKeys)
        thread(isDaemon = true) { while (true) { Thread.sleep(2_000); out.println(); out.flush() } }
        val said = runCatching { WifiHands(manager()).answer(q).toString() }.onFailure { System.err.println("wifi: $it / ${it.cause}") }.getOrDefault("")
        out.println(said); out.flush()
        System.exit(0)
    }

    private fun manager(): WifiManager {
        @Suppress("DEPRECATION") Looper.prepareMainLooper()
        val binder = Class.forName("android.os.ServiceManager").getMethod("getService", String::class.java).invoke(null, Context.WIFI_SERVICE)
        val service = Class.forName("android.net.wifi.IWifiManager\$Stub").getMethod("asInterface", IBinder::class.java).invoke(null, binder)
        return WifiManager::class.java.getDeclaredConstructor(Context::class.java, Class.forName("android.net.wifi.IWifiManager"), Looper::class.java)
            .newInstance(Me, service, Looper.getMainLooper())
    }

    /** Of who asks, the Wi-Fi wants to know no more than this. */
    private object Me : ContextWrapper(null) {
        private const val SHELL = "com.android.shell"
        override fun getPackageName() = SHELL
        override fun getOpPackageName() = SHELL
        override fun getAttributionTag(): String? = null
        override fun getAttributionSource() = AttributionSource.Builder(Process.myUid()).setPackageName(SHELL).build()
        override fun getApplicationContext(): Context = this
        override fun getApplicationInfo() = ApplicationInfo().apply { packageName = SHELL; targetSdkVersion = Build.VERSION.SDK_INT }
    }
}
