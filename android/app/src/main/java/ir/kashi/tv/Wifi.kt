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
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.annotation.RequiresApi
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * The box's Wi-Fi, set from a phone or on the TV (WifiScreen). Android 10 closed it to apps, but not to the shell
 * user: there [WifiShell] does it, through the box's own ADB. Up to Android 9 the app may do the same itself, and
 * from Android 11 on it may at least name a net ([Suggested]). What was found out about all that: docs/wifi.md.
 */
class Wifi(private val ctx: Context, private val shell: ShellKeys) {
    private val wm: WifiManager? = ctx.applicationContext.getSystemService(WifiManager::class.java)
    private val cm: ConnectivityManager = ctx.getSystemService(ConnectivityManager::class.java)
    /** A Wi-Fi beside a cable that is not asked for is let go of: see [join]. */
    private var held: ConnectivityManager.NetworkCallback? = null

    private val prefs = ctx.getSharedPreferences("wifi", Context.MODE_PRIVATE)
    private val given = GivenNets(prefs.getString("nets", null)) { prefs.edit().putString("nets", it).commit() }       // the power may go the next moment
    private val keeper = WifiKeeper()
    /** The way in for a phone while the box is on no net at all. */
    val hotspot = Hotspot(ctx, this, shell)

    private enum class Hand { SHELL, OWN, ASKING, NONE }
    /** Who sets it here. Where both may, the shell user: it needs no location permission, and may change what was set on the TV too. */
    private fun hand(): Hand = when {
        wm == null -> Hand.NONE
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && shell.output("true", 5) != null -> Hand.SHELL
        Build.VERSION.SDK_INT <= Build.VERSION_CODES.P -> Hand.OWN
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> Hand.ASKING
        else -> Hand.NONE
    }

    @Synchronized fun json(): JSONObject {
        val a = ask(hand(), JSONObject(), 13)
        val nets = a?.optJSONArray("nets") ?: JSONArray()
        for (n in nets.objects()) if (given.has(n.getString("ssid"), n.getBoolean("lock"))) n.put("known", true)
        return JSONObject().put("on", wm?.isWifiEnabled == true).put("ssid", a?.optString("ssid") ?: "").put("wired", wired())
            // nothing to be seen: the scan has no permission here, or failed
            .put("can", if (a == null) "" else if (nets.length() > 0) "list" else "name").put("nets", nets)
            .put("given", JSONArray(given.all().map { it.ssid }))
    }

    /** For a home the box is not in yet: it goes onto it by itself once it is there without a cable. */
    fun later(ssid: String, pass: String): String? {
        if (!WifiNets.fits(ssid, pass)) return tx("این اسم یا رمز برای وای‌فای درست نیست", "This name or password can’t be a Wi-Fi’s")
        given.add(ssid, pass)
        return null
    }

    /** Null: neither Kashi nor, where Kashi may touch those, the box has it any more. */
    @Synchronized fun forget(ssid: String): String? {
        val on = tx("تلویزیون همین حالا روی همین وای‌فای است. اول به یکی دیگر یا به کابل وصلش کن.", "The TV is on this very Wi-Fi right now. First connect it to another one, or to a cable.")
        val hand = hand(); val own = wm
        if (own != null && hand == Hand.ASKING && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // without the location permission Android does not say which one it is on
            @Suppress("DEPRECATION")
            if (!wired() && on(NetworkCapabilities.TRANSPORT_WIFI) && WifiNets.name(own.connectionInfo?.ssid).let { it.isEmpty() || it == ssid }) return on
            given.all().firstOrNull { it.ssid == ssid }?.let { suggested(own).forget(it) }
        } else if (ask(hand, JSONObject().put("forget", ssid).put("wired", wired()), 13)?.isNull("error") == false) return on
        given.remove(ssid)
        return null
    }

    val there: Boolean get() = wm != null
    /** Kashi may see the nets around and put the box on one: Android 10 leaves the second to the shell user alone. */
    fun may(): Boolean = hotspot.sees() && hotspot.may() && (Build.VERSION.SDK_INT != Build.VERSION_CODES.Q || shell.known)

    /** On a cable. */
    fun wired(): Boolean = on(NetworkCapabilities.TRANSPORT_ETHERNET)
    fun wireless(): Boolean = on(NetworkCapabilities.TRANSPORT_WIFI)
    /** Who can set the Wi-Fi here (docs/wifi.md); up to five seconds. */
    fun how(): String = hand().name.lowercase()
    /** On a cable or a Wi-Fi. */
    fun up(): Boolean = wired() || wireless()

    @Suppress("DEPRECATION")
    private fun on(transport: Int): Boolean = cm.allNetworks.any { n ->
        val c = cm.getNetworkCapabilities(n)
        c != null && c.hasTransport(transport) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
    }

    /**
     * Null when the box is on it, else what is in the way. [seconds]: for Android's own question on the TV, where it
     * asks one. [keep]: it is a net to come back to.
     */
    @Synchronized fun join(ssid: String, pass: String, seconds: Int = 40, keep: Boolean = true): Words? {
        if (!WifiNets.fits(ssid, pass)) return Words("این اسم یا رمز برای وای‌فای درست نیست", "This name or password can’t be a Wi-Fi’s")
        // beside a cable too it stays up then: the phones learn the box's address on it before the cable is pulled out
        val before = held
        if (before == null) held = object : ConnectivityManager.NetworkCallback() {}.also { c ->
            runCatching { cm.requestNetwork(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), c) }
                .onFailure { Log.w(TAG, "hold", it) }
        }
        val hand = hand(); val own = wm
        val no = if (own != null && hand == Hand.ASKING && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
            suggested(own).join(Net(ssid, pass.ifEmpty { given.pass(ssid) }), given.all(), seconds)
        else {
            val a = ask(hand, JSONObject().put("ssid", ssid).put("pass", pass).put("kept", given.pass(ssid)), 37)
            if (a == null) Words("این باکس نمی‌گذارد. از تنظیمات خود تلویزیون وصلش کن.", "This box doesn’t allow it. Connect it in the TV’s own settings.") else if (a.isNull("error")) null else NoWifi.of(a.optString("error")).said
        }
        if (no == null && keep) given.add(ssid, pass)
        if (no != null && before == null) { held?.let { c -> runCatching { cm.unregisterNetworkCallback(c) } }; held = null }
        return no
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun suggested(own: WifiManager) = Suggested(ctx, own) { on(NetworkCapabilities.TRANSPORT_WIFI) }

    /** Called every few seconds. A box that is on nothing is helped back onto a net Kashi was given: see [WifiKeeper]. */
    fun keep() {
        if (!keeper.due(SystemClock.elapsedRealtime(), up(), hotspot.open.value)) return
        try {
            val hand = hand(); val own = wm
            // what an app has named Android looks for by itself; an app cannot do more than see that it is named
            if (own != null && hand == Hand.ASKING && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) suggested(own).name(given.all(), keeper.long)
            if (hand != Hand.SHELL && hand != Hand.OWN) return
            val a = json()                                      // this turns it on, too
            if (a.getString("ssid").isNotEmpty()) return        // Android was quicker
            // those set on the TV, which only the box has the password of, are among the known ones
            val seen = if (a.getString("can") == "list") a.getJSONArray("nets").objects().filter { it.getBoolean("known") }.map { it.getString("ssid") to it.getInt("level") } else null
            for (ssid in WifiKeeper.order(given.all().map { it.ssid }, seen)) {
                if (up() || hotspot.open.value) return
                val no = join(ssid, "")
                Log.i(TAG, "back on a net it knows: ${no == null}")
                if (no == null) return
            }
        } finally { keeper.tried(SystemClock.elapsedRealtime()) }
    }

    /** Null: nobody Kashi can be here may touch the Wi-Fi, or it failed. */
    private fun ask(hand: Hand, q: JSONObject, seconds: Long): JSONObject? {
        val own = wm ?: return null
        if (hand == Hand.NONE) return null
        if (hand == Hand.SHELL) {
            val said = shell.output("CLASSPATH=${ctx.applicationInfo.sourceDir} exec app_process / ${WifiShell::class.java.name}", seconds, q.toString()) ?: return null
            return said.lines().lastOrNull { it.startsWith("{") }?.let { JSONObject(it) }
        }
        return runCatching { WifiHands(own).answer(q) }.onFailure { Log.w(TAG, "own", it) }.getOrNull()
    }

    private companion object { const val TAG = "Wifi" }
}

/** A Wi-Fi and its password. Not a data class: nothing of it is to come into a log. */
class Net(val ssid: String, val pass: String)

/** Why the box did not get onto a net. The shell user who finds it out ([WifiShell]) tells it by its name: nobody's language is known there. */
internal enum class NoWifi(val said: Words) {
    OTHER(Words("این وای‌فای با این راه وصل نمی‌شود. از تنظیمات خود تلویزیون وصلش کن.", "This Wi-Fi can’t be connected this way. Connect it in the TV’s own settings.")),
    OFF(Words("وای‌فای این باکس روشن نشد", "The box’s Wi-Fi did not turn on")),
    NO_PASS(Words("رمز این وای‌فای را هم بنویس", "Enter this Wi-Fi’s password too")),
    SHORT(Words("رمز وای‌فای دست‌کم ۸ حرف است", "A Wi-Fi password has at least 8 characters")),
    NOT_SEEN(Words("این وای‌فای را پیدا نکردم. مودمش روشن و نزدیک است؟", "I couldn’t find this Wi-Fi. Is its modem on and nearby?")),
    SILENT(Words("مودم جواب نداد. یک بار دیگر بزن.", "The modem didn’t answer. Try once more.")),
    WRONG(Words("رمز درست نبود، یا مودم جواب نداد", "The password was wrong, or the modem didn’t answer"));

    companion object { fun of(code: String) = values().firstOrNull { it.name == code } ?: OTHER }
}

internal fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }

/** Looks every moment whether it is so, up to [ms]. */
internal fun waitFor(ms: Long, done: () -> Boolean): Boolean {
    val end = SystemClock.elapsedRealtime() + ms
    while (true) {
        if (done()) return true
        if (SystemClock.elapsedRealtime() >= end) return false
        Thread.sleep(300)
    }
}

/** The nets Kashi was given, the newest first. They stay in this app: no phone is told a password of them, and no log. */
internal class GivenNets(stored: String?, private val save: (String) -> Unit) {
    private val list = ArrayList<Net>()

    init { runCatching { JSONArray(stored ?: "[]").objects().forEach { list += Net(it.getString("ssid"), it.getString("pass")) } } }

    @Synchronized fun all(): List<Net> = list.toList()
    @Synchronized fun pass(ssid: String): String = list.firstOrNull { it.ssid == ssid }?.pass ?: ""
    /** One of this name that was locked is not an open one. */
    @Synchronized fun has(ssid: String, lock: Boolean): Boolean = list.any { it.ssid == ssid && it.pass.isNotEmpty() == lock }

    /** The box is on it. An empty [pass]: it is open, or the one that was known was right. */
    @Synchronized fun add(ssid: String, pass: String) {
        val n = Net(ssid, pass.ifEmpty { pass(ssid) })
        if (list.firstOrNull()?.let { it.ssid == n.ssid && it.pass == n.pass } == true) return
        list.removeAll { it.ssid == ssid }
        list.add(0, n)
        while (list.size > MAX) list.removeAt(list.size - 1)
        keep()
    }

    @Synchronized fun remove(ssid: String) { if (list.removeAll { it.ssid == ssid }) keep() }

    private fun keep() = save(JSONArray(list.map { JSONObject().put("ssid", it.ssid).put("pass", it.pass) }).toString())

    companion object { const val MAX = 8 }
}

/**
 * When a box without a network is helped. Android keeps the nets it joined and comes back to them by itself, after every
 * start too; so this waits until it has had its time. What is left: a Wi-Fi that is off, as some boxes leave it once a
 * cable was in, a net Android gave up on, and a box that forgot its nets with the power.
 */
internal class WifiKeeper {
    private var since: Long? = null
    private var tries = 0

    /** [busy]: somebody is setting the Wi-Fi at the TV this moment. */
    fun due(now: Long, up: Boolean, busy: Boolean): Boolean {
        if (up) tries = 0
        if (up || busy) { since = null; return false }
        val s = since ?: now.also { since = it }
        return now - s >= pause(tries)
    }

    /** Six minutes: longer than a modem takes that was started together with the box. */
    val long: Boolean get() = tries >= 3

    /** A round is over. */
    fun tried(now: Long) { tries++; since = now }

    companion object {
        /** 25 seconds, then twice as long each time, up to ten minutes: the modem may be starting too. */
        fun pause(tries: Int): Long = minOf(25_000L shl minOf(tries, 5), 600_000L)

        /**
         * Which to try. [seen]: the known ones in reach and how strong each is; the strongest goes first, and of equals the
         * one [given] last. Null: this box may not look around.
         */
        fun order(given: List<String>, seen: List<Pair<String, Int>>?): List<String> = seen
            ?.sortedWith(compareBy({ -it.second }, { n -> given.indexOf(n.first).let { if (it < 0) given.size else it } }))?.map { it.first } ?: given.take(3)
    }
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

    /** There is no Persian digit in any password, only on the keyboard it was written with. */
    fun digits(s: String): String = s.map { c -> if (c.isDigit()) '0' + Character.digit(c, 10) else c }.joinToString("")

    /** As WifiConfiguration takes a password. */
    fun key(pass: String): String {
        val p = digits(pass)
        return if (Regex("[0-9a-fA-F]{64}").matches(p)) p else "\"$p\""
    }
}

/** The work itself, for whoever may do it: the app, or the shell user in [WifiShell]. */
@Suppress("DEPRECATION")
@SuppressLint("MissingPermission")
internal class WifiHands(private val wm: WifiManager) {
    private val began = SystemClock.elapsedRealtime()

    fun answer(q: JSONObject): JSONObject {
        val ssid = q.optString("ssid"); val gone = q.optString("forget")
        return if (gone.isNotEmpty()) JSONObject().put("error", if (here() == gone && !q.optBoolean("wired")) "on" else { saved().filter { WifiNets.name(it.SSID) == gone }.forEach { wm.removeNetwork(it.networkId) }; JSONObject.NULL })
            else if (ssid.isEmpty()) list() else JSONObject().put("error", join(ssid, q.optString("pass"), q.optString("kept"))?.name ?: JSONObject.NULL)
    }

    /** One who asks for the nets wants the Wi-Fi: it is turned on for that, too. */
    private fun list(): JSONObject {
        if (on()) scan(5_000)
        return JSONObject().put("ssid", here()).put("nets", WifiNets.list(seen(), saved().map { WifiNets.name(it.SSID) to locked(it) }.toSet()))
    }

    /** [kept]: the password Kashi has of it, for a box that has none. */
    private fun join(ssid: String, given: String, kept: String): NoWifi? {
        if (!on()) return NoWifi.OFF
        val was = here()
        if (was == ssid) return null
        if (seen().none { it.ssid == ssid }) scan(5_000)
        val there = seen().filter { it.ssid == ssid }.maxByOrNull { it.dbm }
        val kind = when {
            there != null -> WifiNets.kind(there.caps) ?: return NoWifi.OTHER
            // not seen: a hidden one, or this box may not look around
            given.isEmpty() && kept.isEmpty() -> WifiConfiguration.SECURITY_TYPE_OPEN
            else -> WifiConfiguration.SECURITY_TYPE_PSK
        }
        val lock = WifiNets.locked(kind)
        val old = saved().firstOrNull { WifiNets.name(it.SSID) == ssid && (there == null || locked(it) == lock) }
        val pass = given.ifEmpty { if (old == null) kept else "" }
        val asItIs = old != null && (!lock || pass.isEmpty())
        val id = if (old != null && asItIs) old.networkId else {
            if (lock && pass.isEmpty()) return NoWifi.NO_PASS
            if (lock && pass.length < 8) return NoWifi.SHORT
            // one that was set on the TV is not the app's to change (Android 9 and older): then with the password it has
            wm.addNetwork(net(ssid, kind, pass, hidden = there == null)).takeIf { it >= 0 } ?: old?.networkId ?: return NoWifi.OTHER
        }
        val before = if (was.isEmpty()) -1 else wm.connectionInfo.networkId
        wm.enableNetwork(id, true)
        val from = SystemClock.elapsedRealtime()
        var refused = false
        waitFor(24_000 - (from - began)) {
            // Android marks one so after a wrong password; for a moment one that is new is marked so too
            refused = SystemClock.elapsedRealtime() - from > 2_000 && saved().any { it.networkId == id && it.status == WifiConfiguration.Status.DISABLED }
            refused || here() == ssid
        }
        if (here() == ssid) return null
        // forgotten, the phone asks for its password the next time
        if (!asItIs || refused) wm.removeNetwork(id)
        if (before >= 0 && before != id) { wm.enableNetwork(before, true); waitFor(7_000) { here() == was } }
        return if (there == null && seen().isNotEmpty()) NoWifi.NOT_SEEN else if (pass.isEmpty() && !lock) NoWifi.SILENT else NoWifi.WRONG
    }

    private fun net(ssid: String, kind: Int, pass: String, hidden: Boolean) = WifiConfiguration().apply {
        SSID = "\"$ssid\""
        hiddenSSID = hidden
        val lock = WifiNets.locked(kind)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) setSecurityParams(kind)
        else allowedKeyManagement.set(if (lock) WifiConfiguration.KeyMgmt.WPA_PSK else WifiConfiguration.KeyMgmt.NONE)
        if (lock) preSharedKey = WifiNets.key(pass)
    }

    private fun on(): Boolean = wm.isWifiEnabled || wm.setWifiEnabled(true) && waitFor(5_000) { wm.isWifiEnabled }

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
        waitFor(ms) { asked = asked || wm.startScan(); wm.scanResults.any { it.timestamp >= from } }
    }
}

/**
 * From Android 11 on, where the shell user is not to be had: an app may name nets. Android asks on the TV whether it
 * may, once and for all of them, and then joins the ones in reach by itself, after every start too.
 */
@RequiresApi(Build.VERSION_CODES.R)
@SuppressLint("MissingPermission")
private class Suggested(private val ctx: Context, private val wm: WifiManager, private val connected: () -> Boolean) {
    /**
     * Those Android has forgotten with the power, or was not told of yet. The first one ever has it ask on the TV, whoever sits before it: that is
     * for a box that is without a net for [long], as in another home, and not for one whose modem is only slower than itself after a power cut.
     */
    fun name(given: List<Net>, long: Boolean) {
        val named = wm.networkSuggestions.size
        if (named < given.size && (named > 0 || long)) all(given).let { if (it.isNotEmpty()) wm.addNetworkSuggestions(it) }
    }

    fun forget(n: Net) { runCatching { wm.networkSuggestions.filter { it.ssid == n.ssid }.let { if (it.isNotEmpty()) wm.removeNetworkSuggestions(it) } } }

    /** One that Android takes no more, for its password, is left out. */
    private fun all(given: List<Net>) = given.mapNotNull { n -> runCatching { named(n, null, hidden = false) }.getOrNull() }

    fun join(net: Net, given: List<Net>, seconds: Int): Words? {
        if (!wm.isWifiEnabled) return OFF
        // it asks over an app that is on the screen only, and never a second time
        if (HomeActivity.live == null) return Words("اول تلویزیون را ببر روی صفحه‌ی کاشی، بعد دوباره امتحان کن", "First bring the TV to Kashi’s screen, then try again")
        @Suppress("DEPRECATION")
        if (connected() && WifiNets.name(wm.connectionInfo?.ssid) == net.ssid) return null
        // seen only where Kashi has the location permission
        @Suppress("DEPRECATION")
        val around = wm.scanResults.map { WifiNets.Seen(it.SSID ?: "", it.capabilities ?: "", it.level) }
        val there = around.filter { it.ssid == net.ssid }.maxByOrNull { it.dbm }
        val kind = if (there == null) null else WifiNets.kind(there.caps) ?: return NoWifi.OTHER.said
        if (WifiNets.locked(kind) && net.pass.isEmpty()) return NoWifi.NO_PASS.said
        val wanted = try { named(net, kind, hidden = around.isNotEmpty() && there == null) } catch (e: RuntimeException) { return Words("رمز درست نیست: حرف‌هایش را نگاه کن", "The password is not right: check its letters") }

        wm.removeNetworkSuggestions(emptyList())            // all of Kashi's: the box leaves the one it is on by that
        val refused = AtomicBoolean()
        val listener = WifiManager.SuggestionConnectionStatusListener { _, why -> if (why == WifiManager.STATUS_SUGGESTION_CONNECTION_FAILURE_AUTHENTICATION) refused.set(true) }
        var ok = false
        try {
            if (!waitFor(8_000) { !connected() }) return Words("تلویزیون روی وای‌فای دیگری است که کاشی نمی‌تواند عوضش کند. از تنظیمات خود تلویزیون عوضش کن.", "The TV is on another Wi-Fi that Kashi can’t change. Change it in the TV’s own settings.")
            runCatching { wm.addSuggestionConnectionStatusListener(ctx.mainExecutor, listener) }        // it wants the location permission
            when (wm.addNetworkSuggestions(listOf(wanted))) {
                WifiManager.STATUS_NETWORK_SUGGESTIONS_SUCCESS -> {}
                WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_APP_DISALLOWED -> return Words("روی تلویزیون به کاشی اجازه داده نشده بود. از تنظیمات خود تلویزیون وصلش کن.", "Kashi was not given permission on the TV. Connect it in the TV’s own settings.")
                else -> return NoWifi.OTHER.said
            }
            var looked = 0L
            waitFor(seconds * 1_000L) {
                val now = SystemClock.elapsedRealtime()
                // Android looks around by itself, but less and less often
                if (now - looked > 8_000) { looked = now; @Suppress("DEPRECATION") runCatching { wm.startScan() } }
                refused.get() || connected()
            }
            ok = connected()
            return if (ok) null else if (refused.get()) Words("رمز درست نبود", "The password was wrong")
                else Words("وصل نشد. اگر روی تلویزیون سؤالی آمد، «اجازه» (Allow) را بزن و دوباره امتحان کن. شاید هم رمز درست نبود.", "It did not connect. If the TV asked a question, press Allow and try again. The password may also be wrong.")
        } finally {
            runCatching { wm.removeSuggestionConnectionStatusListener(listener) }
            if (!ok) wm.removeNetworkSuggestions(listOf(wanted))
            // the others are named again, for the day this one is not there
            val others = all(given.filter { !ok || it.ssid != net.ssid })
            if (others.isNotEmpty()) wm.addNetworkSuggestions(others)
        }
    }

    private fun named(n: Net, kind: Int?, hidden: Boolean): WifiNetworkSuggestion {
        val pass = WifiNets.digits(n.pass)
        val b = WifiNetworkSuggestion.Builder().setSsid(n.ssid).setIsHiddenSsid(hidden)
        @Suppress("DEPRECATION")
        if (kind == WifiConfiguration.SECURITY_TYPE_SAE) b.setWpa3Passphrase(pass)
        else if (kind == WifiConfiguration.SECURITY_TYPE_OWE) b.setIsEnhancedOpen(true)
        else if (pass.isNotEmpty() && kind != WifiConfiguration.SECURITY_TYPE_OPEN) b.setWpa2Passphrase(pass)
        return b.build()
    }

    private companion object { val OFF = Words("وای‌فای این باکس خاموش است. از تنظیمات خود تلویزیون روشنش کن.", "The box’s Wi-Fi is off. Turn it on in the TV’s own settings.") }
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
