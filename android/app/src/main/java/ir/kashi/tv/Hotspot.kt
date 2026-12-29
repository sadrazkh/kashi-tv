package ir.kashi.tv

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import fi.iki.elonen.NanoHTTPD
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The first Wi-Fi of a box with neither cable nor Wi-Fi, given with a phone that has nothing of Kashi on it. The box
 * makes a net of its own and the TV shows it as a QR code; where it cannot, the phone makes one (its hotspot) by the
 * name and password on the TV, and the box looks for that. Over either the phone opens a page of the box ([Door]),
 * picks the home's Wi-Fi and writes its password. Both are there only while the TV shows them (WifiScreen), ten
 * minutes at most. What works on which Android: docs/wifi.md.
 */
class Hotspot(private val ctx: Context, private val wifi: Wifi, private val shell: ShellKeys) {
    enum class Step { OFF, LOOKING, PERMISSION, LOCATION, OWN, WAITING, PHONE, JOINING, DONE, FAILED }

    /** What the TV shows. [net]: the one to join, to make, or that the box goes to; [url] and [code]: the page. [settings]: only the TV's own settings help. */
    class Now(val step: Step, val said: Words? = null, val net: Net? = null, val url: String = "", val code: String = "", val settings: Boolean = false)

    val now = MutableStateFlow(Now(Step.OFF))
    /** The Wi-Fi screen is on the TV. */
    val open = MutableStateFlow(false)

    private val wm: WifiManager? = ctx.applicationContext.getSystemService(WifiManager::class.java)
    // one after another: the one before takes its net down first
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "hotspot").apply { isDaemon = true } }
    /** Another number: what ran before is over. */
    @Volatile private var turn = 0
    @Volatile private var reservation: WifiManager.LocalOnlyHotspotReservation? = null
    /** Android took its net away. */
    @Volatile private var lost = false

    /** The net a phone is to make: always the same one, so that a phone which has it once needs only to turn it on. */
    private val asked: Net by lazy {
        val prefs = ctx.getSharedPreferences("wifi", Context.MODE_PRIVATE)
        val r = SecureRandom()
        val name = prefs.getString("askedName", null) ?: "Kashi-${1000 + r.nextInt(9000)}"
        val pass = prefs.getString("askedPass", null) ?: "${10_000_000 + r.nextInt(90_000_000)}"
        prefs.edit().putString("askedName", name).putString("askedPass", pass).apply()
        Net(name, pass)
    }

    @Synchronized fun start(phone: Boolean) {
        val me = ++turn
        now.value = Now(Step.LOOKING)
        worker.execute {
            try { if (me == turn) run(me, phone) } catch (e: Exception) { Log.w(TAG, "run", e); show(me, Now(Step.FAILED, NO_NET)) }
        }
    }

    @Synchronized fun stop() { turn++; now.value = Now(Step.OFF) }
    @Synchronized fun fail(said: Words) { turn++; now.value = Now(Step.FAILED, said) }
    /** Waits until its net is down: before that the box may see no other. */
    fun settle() { worker.submit { }.get() }
    @Synchronized private fun show(me: Int, n: Now) { if (me == turn) now.value = n }

    private fun run(me: Int, phone: Boolean) {
        val end = SystemClock.elapsedRealtime() + TEN_MINUTES
        fun on() = me == turn && SystemClock.elapsedRealtime() < end
        val door = Door()
        val page = DoorPage(door)
        var said: Words? = null
        lost = false
        try {
            if (!phone) allow()?.let { return show(me, Now(it)) }
            page.start(10_000, true)
            while (on()) {
                show(me, if (phone) Now(Step.WAITING, said, asked) else Now(Step.LOOKING, said))
                // before its own net is there: a box with one radio cannot look around while it serves
                val a = wifi.json()
                inTheWay(a)?.let { return show(me, Now(Step.FAILED, it, settings = true)) }
                if (phone && !find(me, a, ::on)) break
                val (net, at) = (if (phone) address { true }?.let { Pair(asked, it) } else own(::on)) ?: return show(me, Now(Step.FAILED, NO_NET))
                val url = "http://$at:$PORT/"

                // on the phone's net it can look around still, and the home's may have come into reach
                val nets = (if (phone) wifi.json() else a).getJSONArray("nets")
                door.open(JSONArray(nets.objects().filter { !same(it.getString("ssid"), net.ssid) }), said)
                var shown = ""
                while (on() && door.got == null && !lost) {
                    // another one after too many wrong ones
                    if (door.code != shown) { shown = door.code; show(me, Now(if (phone) Step.PHONE else Step.OWN, said, net, url, shown)) }
                    Thread.sleep(300)
                }
                val got = door.got
                if (got == null) { if (lost && on()) show(me, Now(Step.FAILED, NO_NET)); if (lost) return; break }
                Thread.sleep(2_000)                             // the phone is to have its answer first
                show(me, Now(Step.JOINING, net = Net(got.ssid, "")))
                unmake()
                val no = wifi.join(got.ssid, got.pass, 90) ?: return show(me, Now(Step.DONE, net = Net(got.ssid, "")))
                said = Words("«\u2068${got.ssid}\u2069»: ${no.fa}", "“\u2068${got.ssid}\u2069”: ${no.en}")
            }
            // the time is over
            if (me == turn) open.value = false
        } finally {
            unmake()
            page.stop()
            quiet()
        }
    }

    /** Nothing a phone gives would help. */
    private fun inTheWay(a: JSONObject): Words? = when {
        a.getString("can").isEmpty() -> Words("این باکس نمی‌گذارد کاشی وای‌فایش را تنظیم کند. در تنظیمات خود تلویزیون وصلش کن.", "This box doesn’t let Kashi set its Wi-Fi. Connect it in the TV’s own settings.")
        !a.getBoolean("on") -> Words("وای‌فای این باکس خاموش است. از تنظیمات خود تلویزیون روشنش کن.", "The box’s Wi-Fi is off. Turn it on in the TV’s own settings.")
        else -> null
    }

    // ---- the phone's own net

    /** Waits for it and joins it. */
    private fun find(me: Int, first: JSONObject, on: () -> Boolean): Boolean {
        var a = first
        while (on()) {
            if (same(a.getString("ssid"), asked.ssid)) return true
            // a phone's keyboard may have made a capital of a small letter
            val name = if (a.getString("can") == "list") a.getJSONArray("nets").objects().map { it.getString("ssid") }.firstOrNull { same(it, asked.ssid) } else asked.ssid
            if (name != null) {
                val no = wifi.join(name, asked.pass, 60, keep = false) ?: return true
                // it is there to be seen, so its password is another one
                if (a.getString("can") == "list") show(me, Now(Step.WAITING, Words("هات‌اسپات گوشی را دیدم، ولی وصل نشد. رمزش باید همین باشد. (${no.fa})", "I saw the phone’s hotspot, but it did not connect. Its password must be this one. (${no.en})"), asked))
            }
            if (on()) Thread.sleep(2_000)
            a = wifi.json()
        }
        return false
    }

    private fun same(a: String, b: String) = a.trim().equals(b, ignoreCase = true)

    // ---- the box's own net

    /** What Android wants to be asked for before an app makes a net; from 13 on the location only to see the nets around. */
    val permissions: Array<String> = listOfNotNull(Manifest.permission.NEARBY_WIFI_DEVICES.takeIf { Build.VERSION.SDK_INT >= 33 },
        Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION).toTypedArray()

    private fun has(p: String) = ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    fun may(): Boolean = has(permissions.first())
    /** It may see the nets around without the shell user. */
    fun sees(): Boolean = has(Manifest.permission.ACCESS_FINE_LOCATION)

    /** Up to Android 12 an app's net wants the box's location switched on, too. */
    @Suppress("DEPRECATION")
    private fun located(): Boolean = Build.VERSION.SDK_INT >= 33 ||
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) ctx.getSystemService(LocationManager::class.java).isLocationEnabled
        else Settings.Secure.getInt(ctx.contentResolver, Settings.Secure.LOCATION_MODE, 0) != Settings.Secure.LOCATION_MODE_OFF

    /** The location was off and is to be so again. */
    private var lit = false

    /** Null: the box may make a net. Where Kashi has the box's ADB it gives itself what is missing, with nothing to press on the TV. */
    private fun allow(): Step? {
        if (may() && located()) return null
        val light = !located()
        shell.output((permissions.map { "pm grant ${ctx.packageName} $it" } + if (light) location(true) else emptyList()).joinToString("; "), 10)
        lit = light && located()
        return if (!may()) Step.PERMISSION else if (!located()) Step.LOCATION else null
    }

    private fun quiet() { if (lit) { lit = false; shell.output(location(false).joinToString("; "), 5) } }

    /** Up to Android 9 it is on while one of its two sources is. */
    private fun location(on: Boolean): List<String> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) listOf("settings put secure location_mode ${if (on) 3 else 0}")
        else listOf("network", "gps").map { "settings put secure location_providers_allowed ${if (on) "+" else "-"}$it" }

    private fun address(fits: (String) -> Boolean): String? {
        var at: String? = null
        waitFor(8_000) { at = Link.homeAddresses().firstOrNull(fits); at != null || lost }
        return at
    }

    /**
     * Its own net and its address on it. Where the box is just joining a Wi-Fi, Android 11 says that its own is there and takes it
     * back in the same moment, or takes the address from it. So it is asked again soon after that one is down, before the box joins
     * anything again, and once more later.
     */
    private fun own(on: () -> Boolean): Pair<Net, String>? {
        val till = SystemClock.elapsedRealtime() + 35_000
        for (wait in listOf(0L, 1_000L, 1_000L, 4_000L)) {
            Thread.sleep(wait)
            if (!on() || SystemClock.elapsedRealtime() > till) return null
            val before = Link.homeAddresses()
            val net = make()
            if (net != null) {
                val at = address { it !in before }
                if (at != null) { Thread.sleep(700); if (!lost) return Pair(net, at) }
            } else if (!byChance) return null
            unmake()
        }
        return null
    }
    /** It was Android's own fault that there was none, not that this box makes none. */
    @Volatile private var byChance = false

    /** Null: this box makes none. Android gives it a name and a password by chance, others each time. */
    @SuppressLint("MissingPermission")
    private fun make(): Net? {
        val wm = wm ?: return null
        val said = CompletableFuture<WifiManager.LocalOnlyHotspotReservation?>()
        lost = false; byChance = false
        try {
            wm.startLocalOnlyHotspot(object : WifiManager.LocalOnlyHotspotCallback() {
                // when nobody waits for it any more it is given back
                override fun onStarted(r: WifiManager.LocalOnlyHotspotReservation) { reservation = r; if (!said.complete(r)) { reservation = null; r.close() } }
                // may come right after onStarted, too
                override fun onFailed(reason: Int) {
                    Log.w(TAG, "own net: $reason")
                    byChance = reason != WifiManager.LocalOnlyHotspotCallback.ERROR_TETHERING_DISALLOWED
                    lost = reservation != null
                    said.complete(null)
                }
                override fun onStopped() { lost = reservation != null }
            }, Handler(Looper.getMainLooper()))
        } catch (e: RuntimeException) { Log.w(TAG, "own net", e); byChance = e is IllegalStateException; return null }     // no permission after all, or one is there already
        val r = runCatching { said.get(20, TimeUnit.SECONDS) }.getOrElse { said.complete(null); said.get() } ?: return null
        @Suppress("DEPRECATION")
        val net = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) r.softApConfiguration.let { Net(it.ssid ?: "", it.passphrase ?: "") }
            else r.wifiConfiguration.let { Net(bare(it?.SSID), bare(it?.preSharedKey)) }
        return net.takeIf { it.ssid.isNotEmpty() }
    }

    private fun bare(s: String?): String = WifiNets.name(s).ifEmpty { s ?: "" }

    /** Its net goes down, and where the radio is one for both the Wi-Fi comes back after it. */
    private fun unmake() {
        val r = reservation ?: return
        reservation = null
        r.close()
        waitFor(12_000) { wm?.isWifiEnabled == true }
        Thread.sleep(1_000)
    }

    companion object {
        private const val TAG = "Hotspot"
        const val PORT = 8767
        private const val TEN_MINUTES = 600_000L
        private val NO_NET = Words("این باکس نتوانست وای‌فای موقت بسازد. با هات‌اسپات گوشی امتحان کن.", "This box couldn’t make a temporary Wi-Fi. Try with the phone’s hotspot.")

        /** As the cameras of iPhones and Androids read a net. */
        internal fun qrText(n: Net): String = "WIFI:T:WPA;S:${escaped(n.ssid)};P:${escaped(n.pass)};;"
        private fun escaped(s: String) = s.map { if (it in "\\;,:\"") "\\$it" else "$it" }.joinToString("")
    }
}

/**
 * What a phone may do on the box's page for its first Wi-Fi: see the nets, and give one. Nothing without the code on the
 * TV, which its QR code carries. It is no pairing: that comes after, on the home's own net. No Android in it, for the tests.
 */
internal class Door {
    private val random = SecureRandom()
    @Volatile var code: String = fresh()
        private set
    /** What a phone gave. */
    @Volatile var got: Net? = null
        private set
    private var misses = 0
    /** Another number: the box was away in between and is back, with something [said]. */
    private var round = 0
    private var nets = JSONArray()
    private var said: Words? = null

    @Synchronized fun open(nets: JSONArray, said: Words?) { this.nets = nets; this.said = said; got = null; round++ }

    @Synchronized fun answer(path: String, o: JSONObject): JSONObject {
        val given = WifiNets.digits(o.optString("code")).filterNot { it == ' ' }
        if (given != code) {
            // as in Pairing: guessing never closes in on it
            if (given.isNotEmpty() && ++misses >= Pairing.MAX_MISSES) { misses = 0; code = fresh() }
            return no(tx("کد درست نیست. کد روی تلویزیون را نگاه کن.", "That code is not right. Look at the code on the TV.")).put("code", true)
        }
        if (path != "/join") return JSONObject().put("round", round).put("nets", nets).put("said", said?.toString() ?: "")
        val ssid = o.optString("ssid"); val pass = o.optString("pass")
        val net = nets.objects().firstOrNull { it.optString("ssid") == ssid }
        return when {
            !WifiNets.fits(ssid, pass) -> no(tx("این اسم یا رمز برای وای‌فای درست نیست", "This name or password can’t be a Wi-Fi’s"))
            pass.isNotEmpty() && pass.length !in 8..63 -> no(tx("رمز وای‌فای باید ۸ تا ۶۳ حرف باشد", "A Wi-Fi password has 8 to 63 characters"))
            pass.isEmpty() && net != null && net.optBoolean("lock") && !net.optBoolean("known") -> no(tx("رمز این وای‌فای را هم بنویس", "Enter this Wi-Fi’s password too"))
            got != null -> no(tx("تلویزیون دارد وصل می‌شود. روی خودش را نگاه کن.", "The TV is connecting. Look at its screen."))
            else -> { got = Net(ssid, pass); JSONObject().put("ok", true).put("round", round) }
        }
    }

    private fun no(why: String) = JSONObject().put("error", why)
    private fun fresh() = (random.nextInt(900_000) + 100_000).toString()
}

/** [Door] on the net. A page of its own, in one piece: the phones' own page wants pairing, and forgets it at another address. */
private class DoorPage(private val door: Door) : NanoHTTPD(Hotspot.PORT) {
    override fun useGzipWhenAccepted(r: Response): Boolean = false

    override fun serve(s: IHTTPSession): Response {
        if (!WebServer.isHome(s.remoteIpAddress)) return newFixedLengthResponse(Response.Status.FORBIDDEN, MIME_PLAINTEXT, "home network only")
        if (s.method != Method.POST) return newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", doorPage()).apply { addHeader("Cache-Control", "no-store") }
        val size = s.headers["content-length"]?.toIntOrNull() ?: 0
        if (size !in 0..4096) return newFixedLengthResponse(Response.Status.BAD_REQUEST, MIME_PLAINTEXT, "too large").apply { addHeader("Connection", "close") }
        val b = ByteArray(size)
        var at = 0
        while (at < size) { val n = s.inputStream.read(b, at, size - at); if (n < 0) break; at += n }
        val o = runCatching { JSONObject(String(b, 0, at, Charsets.UTF_8)) }.getOrElse { JSONObject() }
        return newFixedLengthResponse(Response.Status.OK, "application/json; charset=utf-8", door.answer(s.uri, o).toString()).apply { addHeader("Cache-Control", "no-store") }
    }
}

/**
 * For every phone there is, old ones too, and with nothing to fetch: there is no internet behind it. It speaks as the TV beside it
 * does. In the script an English ’ is no ': that one ends the text.
 */
internal fun doorPage(): String {
    val ltr = Tongue.english
    return """<!doctype html>
<html lang="${if (ltr) "en" else "fa"}" dir="${if (ltr) "ltr" else "rtl"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${tx("وای‌فای تلویزیون", "TV Wi-Fi")}</title>
<style>
body { margin: 0 auto; max-width: 30em; padding: 20px 16px 40px; background: #251c35; color: #fff1d7; font: 18px/1.7 -apple-system, Roboto, sans-serif; }
h1 { font-size: 25px; margin: 0 0 8px; }
[hidden] { display: none !important; }
#said { min-height: 1.7em; margin: 0 0 12px; color: #ffbf66; font-weight: bold; }
label { display: block; margin: 14px 0; }
input { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 13px; border: 2px solid #6d5670; border-radius: 13px; background: #fff; color: #15201f; font: 20px/1.4 ui-monospace, Menlo, monospace; }
button { display: block; width: 100%; margin: 9px 0; padding: 14px 16px; border: 2px solid transparent; border-radius: 14px; background: #452e47; color: inherit; font: inherit; text-align: ${if (ltr) "left" else "right"}; }
button.on { border-color: #ffbf66; }
#go { background: #ffbf66; color: #291d33; font-weight: bold; text-align: center; font-size: 21px; }
small { float: ${if (ltr) "right" else "left"}; opacity: .75; }
</style></head><body>
<h1>${tx("وای‌فای خانه را به تلویزیون بده", "Give the TV your home Wi-Fi")}</h1>
<p id="said" role="status"></p>
<form id="form">
<label id="codeBox" hidden>${tx("کد روی تلویزیون", "The code on the TV")}<input id="code" dir="ltr" inputmode="numeric" autocomplete="off"></label>
<div id="rest" hidden>
<div id="nets"></div>
<label id="nameBox" hidden>${tx("اسم وای‌فای، درست همان‌طور که هست", "Wi-Fi name, exactly as it is")}<input id="name" dir="ltr" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
<label id="passBox" hidden>${tx("رمز این وای‌فای", "Password of this Wi-Fi")}<input id="pass" dir="ltr" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
</div>
<button id="go">${tx("ادامه", "Continue")}</button>
</form>
<script>
var by = function (id) { return document.getElementById(id); }, code = location.hash.slice(1), round = 0, net = null, tries = 0;
function say(t) { by('said').textContent = t; }
function ask(path, o) {
  o.code = code;
  return fetch(path, { method: 'POST', body: JSON.stringify(o) }).then(function (r) { return r.json(); });
}
function wantCode(why) { code = ''; by('codeBox').hidden = false; by('rest').hidden = true; by('go').hidden = false; by('go').textContent = '${tx("ادامه", "Continue")}'; say(why || '${tx("کد روی تلویزیون را بنویس.", "Enter the code on the TV.")}'); by('code').focus(); }
function pick(n, b) {
  net = n;
  var all = by('nets').children;
  for (var i = 0; i < all.length; i++) all[i].className = all[i] === b ? 'on' : '';
  by('nameBox').hidden = !!n.ssid;
  by('passBox').hidden = !!n.ssid && !n.lock;
  by('pass').value = ''; by('pass').placeholder = n.known ? '${tx("خالی: همان که تلویزیون دارد", "Empty: the one the TV has")}' : '';
  by('go').hidden = false; by('go').textContent = '${tx("وصل کن", "Connect")}';
  if (n.ssid && n.lock && !n.known) by('pass').focus();
}
function draw(a) {
  round = a.round; net = null; by('codeBox').hidden = true; by('rest').hidden = false; by('go').hidden = true;
  by('nets').textContent = ''; by('nameBox').hidden = by('passBox').hidden = true;
  a.nets.concat([{ ssid: '' }]).forEach(function (n) {
    var b = document.createElement('button'), s = document.createElement('small'), t = document.createElement('bdi');
    b.type = 'button'; t.textContent = n.ssid || '${tx("یکی دیگر، اسمش را می‌نویسم…", "Another one, I’ll type its name…")}';
    s.textContent = !n.ssid ? '' : n.known ? '${tx("رمزش را دارم", "Password saved")}' : n.lock ? '' : '${tx("بی‌رمز", "No password")}';
    b.appendChild(t); b.appendChild(s); b.onclick = function () { pick(n, b); };
    by('nets').appendChild(b);
    if (!n.ssid && !a.nets.length) pick(n, b);
  });
  say(a.said || '${tx("وای‌فای خانه کدام است؟", "Which one is your home Wi-Fi?")}');
}
function look() {
  if (!code) return wantCode();
  say('${tx("یک لحظه…", "One moment…")}');
  ask('/look', {}).then(function (a) { if (a.error) wantCode(a.error); else draw(a); }, function () { say('${tx("تلویزیون جواب نداد. گوشی هنوز به وای‌فای تلویزیون وصل است؟", "The TV didn’t answer. Is the phone still on the TV’s Wi-Fi?")}'); by('go').hidden = false; by('go').textContent = '${tx("دوباره", "Try again")}'; });
}
/* the box went to the home's net: where it can, it comes back to say that it was the wrong password */
function wait() {
  if (++tries > 40) return;
  setTimeout(function () { ask('/look', {}).then(function (a) { if (a.round > round) draw(a); else wait(); }, wait); }, 3000);
}
by('form').onsubmit = function (e) {
  e.preventDefault();
  if (!by('codeBox').hidden) { code = by('code').value.replace(/\s/g, ''); return look(); }
  if (!net) return look();
  var ssid = net.ssid || by('name').value.trim(), pass = by('passBox').hidden ? '' : by('pass').value;
  if (!ssid) return by('name').focus();
  if (net.ssid && net.lock && !net.known && !pass) { say('${tx("رمز را هم بنویس.", "Enter the password too.")}'); return by('pass').focus(); }
  by('go').hidden = true; say('${tx("یک لحظه…", "One moment…")}');
  ask('/join', { ssid: ssid, pass: pass }).then(function (a) {
    if (a.error) { by('go').hidden = false; if (a.code) return wantCode(a.error); return say(a.error); }
    by('rest').hidden = true; tries = 0; wait();
    say('${tx("رسید. حالا تلویزیون را نگاه کن: دارد وصل می‌شود. اگر رمز درست نبود، مربع‌های تازه‌ی روی تلویزیون را دوباره بگیر.", "Got it. Now look at the TV: it is connecting. If the password was wrong, scan the new squares on the TV again.")}');
  }, function () { by('go').hidden = false; say('${tx("تلویزیون جواب نداد. یک بار دیگر بزن.", "The TV didn’t answer. Try once more.")}'); });
};
/* its square was scanned again, with another code */
onhashchange = function () { location.reload(); };
look();
</script></body></html>"""
}
