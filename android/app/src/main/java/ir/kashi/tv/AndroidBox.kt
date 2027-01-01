package ir.kashi.tv

import android.app.ActivityManager
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.StatFs
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.KeyEvent
import androidx.core.graphics.drawable.toBitmap
import com.irnetfree.vpn.core.DeepLink
import com.irnetfree.vpn.core.Store
import com.irnetfree.vpn.ui.MainActivity
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import com.irnetfree.vpn.vpn.XrayVpnService
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.text.Collator
import java.time.Instant
import java.time.ZonedDateTime
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** The box itself: what a phone's request does on it. Called on the web server's threads. */
class AndroidBox(private val ctx: Context, private val parts: Kashi.Parts) : Box {
    private val pm = ctx.packageManager
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private val power = ctx.getSystemService(PowerManager::class.java)
    val installer = Installer(ctx, parts.shell, { whatsNew.of(it); parts.news.found(it) }, { parts.usage.last() }) { start(it) }
    val whatsNew: WhatsNew by lazy { WhatsNew(File(ctx.filesDir, "whatsnew.json"), installer::notes) }

    override fun state(): JSONObject {
        val stream = AudioManager.STREAM_MUSIC; val wish = wish(); val onNow = onTv.json()
        return JSONObject()
            .put("name", Build.MODEL)
            .put("android", Build.VERSION.RELEASE)
            .put("abi", Build.SUPPORTED_ABIS.firstOrNull() ?: "")
            .put("keys", RemoteKeys.live != null)
            .put("realKeys", RemoteKeys.REAL_KEYS || parts.shell.up)
            .put("version", BuildConfig.VERSION_NAME)
            .put("parts", JSONObject().put("vpn", BuildConfig.VPN_VERSION).put("live", BuildConfig.LIVE_VERSION).apply { if (FilmApp.BUILT) put("film", BuildConfig.FILM_VERSION) })
            .apply { parts.filmApp.json()?.let { put("vod", it) } }
            .put("autoUpdate", parts.autoUpdate)
            .put("update", JSONObject().put("latest", parts.news.latest).put("ask", parts.news.ask.value.isNotEmpty()).put("own", installer.own.value.name.lowercase())
                .put("brings", JSONArray(whatsNew.lines.value.map { "$it" })))
            .put("screen", parts.screen.can)
            .put("films", films.brief())
            .put("fast", parts.shell.known)                         // the quick way to the picture (Screen)
            .put("apps", Kashi.apps.value.hashCode())               // another number: the list is another
            // the phones' app: its page, and what it needs to know this box
            .put("app", JSONObject().put("url", if (parts.link.site) Link.SITE else "").put("here", parts.link.here() ?: "")
                .put("all", JSONArray(Link.homeAddresses())))
            .put("clock", parts.clock.json())
            .put("wifi", JSONObject().put("wired", parts.wifi.wired()))
            .put("install", installer.said.value?.toString() ?: "").put("installing", installer.said.value === Installer.NOW)
            .put("away", JSONObject().put("url", parts.place?.let { parts.away.address(it) } ?: "").put("up", parts.away.up).put("version", if (parts.place != null && parts.away.up) parts.away.version else "").put("udp", parts.away.bridge).put("open", parts.away.open)
                .put("no", if (parts.place == null) "" else parts.away.no).put("until", if (parts.place == null) 0 else parts.away.until))
            .put("home", isHome() || RemoteKeys.live != null)       // the key service leads there from any other launcher
            .put("start", wish.name.lowercase())                    // what is missing for Kashi to be there after a start
            .put("access", parts.access.missing(wish))
            .put("now", onNow ?: JSONObject.NULL).put("front", onTv.front(quiet = onNow == null || onNow.optString("state") == Heard.PAUSED) ?: "")
            .put("network", hasNetwork(ctx)).put("usage", parts.usage.told()?.let { JSONObject().put("today", it.sofar) } ?: JSONObject.NULL)
            .put("volume", JSONObject().put("level", audio.getStreamVolume(stream)).put("max", audio.getStreamMaxVolume(stream))
                .put("muted", audio.isStreamMute(stream)).put("fixed", audio.isVolumeFixed))
            .put("vpn", JSONObject().put("wanted", parts.vpnWanted).put("state", VpnState.state.value.name.lowercase())
                .put("label", servers.label()).put("error", Discreet.text(VpnState.lastError.value))
                .put("config", hasConfig()).put("allowed", Access.vpn(ctx)))
    }

    // ---- keys

    override fun key(k: Key): Boolean {
        when (k) {
            Key.VOLUP -> return volume(AudioManager.ADJUST_RAISE)
            Key.VOLDOWN -> return volume(AudioManager.ADJUST_LOWER)
            Key.MUTE -> return volume(AudioManager.ADJUST_TOGGLE_MUTE)
            Key.PLAY -> {
                // where Kashi knows of nothing Android may: without the permission for it, or in an app that tells nothing
                if (!onTv.toggle()) for (a in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) audio.dispatchMediaKeyEvent(KeyEvent(a, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                return true
            }
            else -> {}
        }
        if (k == Key.HOME) {
            Kashi.toTiles(parts)
            Kashi.left = false
            return goHome() || parts.shell.press(KeyEvent.KEYCODE_HOME)
        }
        // the live TV opens its own keyboard at that key, and what is written on the phone is ready
        if (k == Key.ENTER) return live.enter() || parts.shell.press(KeyEvent.KEYCODE_ENTER) || RemoteKeys.live?.enter() ?: false
        // our own screen takes keys with no permission at all
        HomeActivity.live?.let { it.press(k); return true }
        if (!RemoteKeys.REAL_KEYS) CODES[k]?.let { if (parts.shell.press(it)) return true }
        return RemoteKeys.live?.press(k) ?: false
    }

    private fun volume(how: Int): Boolean {
        audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, how, AudioManager.FLAG_SHOW_UI)
        return true
    }

    override fun type(text: String): Boolean = RemoteKeys.live?.type(text) ?: false

    override fun tap(x: Double, y: Double): Boolean {
        val s = parts.screen.size
        val px = (x * s.x).toInt().coerceIn(0, s.x - 1); val py = (y * s.y).toInt().coerceIn(0, s.y - 1)
        HomeActivity.live?.let { it.touch(px, py); return true }
        return RemoteKeys.live?.tap(px, py) ?: parts.shell.tap(px, py)
    }

    /** Where one writes on the TV, as it was last seen; null: nowhere. */
    @Volatile private var field: JSONObject? = null
    /** Where the QR code on the TV leads to, while an app shows one; null: there is none. */
    @Volatile private var qr: String? = null
    /** One number for both, as the phones wait for another one; 0: neither. */
    private fun fieldId(f: JSONObject? = field, q: String? = qr) = if (q == null) f?.toString().hashCode() else "$f $q".hashCode()
    private val looking = AtomicBoolean()

    /**
     * Android says nothing by itself when that changes, and in some apps finding it takes longer than a
     * picture does: it is looked for beside them, so that no picture waits for it.
     */
    private fun lookForField() {
        if (!looking.compareAndSet(false, true)) return
        fun find() = RemoteKeys.live?.takeIf { HomeActivity.live == null }?.field()
        field = find()                                      // the first answer knows it already
        thread(name = "field") {
            try {
                while (true) {
                    Thread.sleep(300)
                    if (!parts.screen.wanted()) break
                    val f = find()
                    if (f?.toString() != field?.toString()) { field = f; parts.screen.wake() }
                }
            } finally { looking.set(false) }
        }
    }

    private val reading = AtomicBoolean()

    /**
     * An app's sign-in page stands still and is silent. While anything plays nothing is looked for: that is
     * work a film needs the box for, and a code shown in a film is not one to sign in with.
     */
    private fun lookForQr() {
        if (!reading.compareAndSet(false, true)) return
        fun told(url: String?) { if (url != qr) { qr = url; parts.screen.wake() } }
        thread(name = "qr") {
            var last = 0L; var at = 0L; var missed = false          // the picture read last, and when
            try {
                while (true) {
                    Thread.sleep(300)
                    if (!parts.screen.wanted()) break
                    val shot = parts.screen.now()
                    if (shot?.jpeg == null || HomeActivity.live != null || audio.isMusicActive) { last = 0; told(null); continue }
                    val t = SystemClock.uptimeMillis()
                    // one that has come to rest, as it is the sharper one; where something always moves, now and then
                    if (shot.n == last || (t - shot.at < 500 && t - at < 2_500)) continue
                    at = t
                    val url = read(shot.jpeg)
                    if (url == null && qr != null && !missed) { missed = true; continue }   // once more: it may have been a poor picture
                    missed = false; last = shot.n; told(url)
                }
            } finally { qr = null; reading.set(false) }
        }
    }
    private fun read(jpeg: ByteArray): String? = runCatching {
        val b = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size)
        val points = IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }
        Qr.read(points, b.width, b.height)
    }.getOrNull()

    override fun screen(after: Long, field: Int, ms: Long): Box.Look {
        lookForField(); lookForQr()
        val shot = parts.screen.next(after, ms) { fieldId() != field }
        val f = this.field; val q = qr
        return Box.Look(JSONObject().put("n", shot?.n ?: after).put("field", f ?: JSONObject.NULL).put("qr", q ?: JSONObject.NULL).put("fieldId", fieldId(f, q))
            .put("dark", shot != null && shot.jpeg == null), shot?.jpeg)
    }

    // ---- apps and links

    /** (package, label) of everything a launcher would show, in the order the TV and the phones list them in. */
    fun launchable(): List<Pair<String, String>> =
        listOf(Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER)
            .flatMap { c -> pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(c), 0) }
            .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
            // the live TV is a part of Kashi, and so is Kashi Film once it has its address; one that was put on by itself is not listed beside it
            .filter { it.first != ctx.packageName && it.first != LiveWay.PKG && !(it.first == FilmApp.PKG && parts.filmApp.given) }
            .plus(LiveWay.PKG to Tile.liveTile.label).let { if (parts.filmApp.given) it.plus(FilmApp.PKG to Tile.filmAppTile.label) else it }
            .distinctBy { it.first }.sortedWith(compareBy(Collator.getInstance(Locale("fa"))) { it.second })

    override fun apps(): JSONArray {
        val s = Kashi.onMain { Store.get(ctx).settings }
        return JSONArray((Kashi.apps.value ?: launchable()).map { (pkg, label) ->
            JSONObject().put("pkg", pkg).put("label", Tile.appName(pkg, label)).put("bypass", Bypass.has(s.perAppMode, s.perApps, pkg))
        })
    }

    fun iconBitmap(pkg: String): Bitmap? = runCatching {
        (if (pkg == LiveWay.PKG) ctx.getDrawable(ir.kashi.live.R.drawable.icon)!! else if (pkg == FilmApp.PKG && parts.filmApp.given) ctx.getDrawable(parts.filmApp.icon)!! else pm.getApplicationIcon(pkg)).toBitmap(192, 192)
    }.getOrNull()

    override fun icon(pkg: String): ByteArray? = iconBitmap(pkg)?.let { b ->
        ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    override fun openApp(pkg: String): String? {
        if (pkg == LiveWay.PKG) return start(Intent(ctx, ir.kashi.live.MainActivity::class.java))?.toString()
        if (pkg == FilmApp.PKG && parts.filmApp.given) return start(parts.filmApp.intent)?.toString()
        val i = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg) ?: return tx("این برنامه روی تلویزیون نصب نیست", "This app is not on the TV")
        return start(i)?.toString()
    }

    override fun openLink(url: String): String? {
        val view = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        if (Links.isYoutube(url)) {
            val app = YOUTUBE.map { Intent(view).setPackage(it) }.firstOrNull { it.resolveActivity(pm) != null }
            if (app != null) return start(app)?.toString()
        }
        return start(view)?.toString()
    }

    fun open(t: Tile): String? = when (t.kind) { Tile.LINK -> openLink(t.target); Tile.PHOTOS -> showPhotos(); Tile.FILMS -> if (t.target == Archive.PLACE) parts.cinema.showArchive() else parts.cinema.showFilms(); Tile.CALL -> null.also { Kashi.calling.value = Calling("", "") }; else -> openApp(t.target) }

    /** Where the Home key and every start lead to; Android itself while it would ask which one. */
    private fun home(): String? = pm.resolveActivity(HOME, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName

    /** Kashi is that screen. */
    fun isHome(): Boolean = home() == ctx.packageName

    /** The home screens beside Kashi. Android's stand-in while it starts and a first set-up are one too, and lead nowhere. */
    private fun otherHomes(): List<ResolveInfo> = pm.queryIntentActivities(HOME, PackageManager.MATCH_DEFAULT_ONLY)
        .filter { val p = it.activityInfo.packageName; p != ctx.packageName && p !in RemoteKeys.SETTINGS && !Regex("setup|provision").containsMatchIn(p) }

    /** What the TV cannot be without: closed from afar, nobody there could open it again. */
    fun launchers(): Set<String> = otherHomes().map { it.activityInfo.packageName }.toSet() + listOfNotNull(home()) + ASKS + "com.android.systemui"

    /** The home screen this box came with. */
    private fun otherHome(): ComponentName? = otherHomes().maxByOrNull { it.priority }?.activityInfo?.let { ComponentName(it.packageName, it.name) }

    /** What the TV and the phones ask for (HomeKeeper). A box may rank its own launcher above all that an app can be: then to be chosen changes nothing. */
    fun wish(): HomeKeeper.Wish = HomeKeeper.wish(home = isHome(), keys = RemoteKeys.live != null || RemoteKeys.given(ctx),
        first = otherHomes().none { it.priority > 0 } && !(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && ctx.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_HOME) == true),
        opens = mayOpen())

    /**
     * Android's own "which home?", and where it does not ask that, the page of its settings. The question comes only while
     * none is chosen for always, and it forgets that one when there is a home screen it has not seen before.
     */
    fun chooseHome(by: Context): Words? {
        if (isHome()) return null
        if (home() != ASKS && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            val oneMore = ComponentName(ctx, "ir.kashi.tv.OneMoreHome")
            pm.setComponentEnabledSetting(oneMore, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
            home()
            pm.setComponentEnabledSetting(oneMore, PackageManager.COMPONENT_ENABLED_STATE_DEFAULT, PackageManager.DONT_KILL_APP)
        }
        if (home() == ASKS) return start(Intent(HOME), by)
        return toPage(Intent(Settings.ACTION_HOME_SETTINGS), by)
    }

    /** One of the TV's own pages. [no]: what is said where it has none. */
    private fun toPage(page: Intent, by: Context? = null, no: Words = NO_PAGE): Words? =
        if (pm.resolveActivity(page, 0)?.activityInfo?.name?.let { Access.empty(it) } == true) no else start(page, by)?.let { if (it == NOT_ALLOWED) it else no }

    /** The page where one app is let over another. Not every TV has it. */
    fun askOver(by: Context? = null): Words? {
        val page = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
        return start(Intent(page).setData(Uri.parse("package:${ctx.packageName}")), by)?.let { start(page, by) }?.let { if (it == NOT_ALLOWED) it else NO_PAGE }
    }

    /** What HomeKeeper goes by after [start]. The ADB line may put a question on the TV: where the key service is given, it has a while to come first. */
    fun seen(start: Kashi.Start): HomeKeeper.Now {
        val ms = SystemClock.elapsedRealtime() - start.at
        return HomeKeeper.Now(ms, front(), Kashi.left || Kashi.used, audio.isMusicActive,
            starter() != null || isHome() || (parts.shell.known && (ms > 15_000 || !RemoteKeys.given(ctx))), HomeActivity.comes, start.heard - start.at)
    }

    private fun front(): HomeKeeper.Front {
        if (HomeActivity.live != null) return HomeKeeper.Front.KASHI
        if (HomeActivity.shown) return HomeKeeper.Front.QUESTION
        val homes = otherHomes().map { it.activityInfo.packageName }
        // where no home screen is chosen for always, a start ends at Android's question for it, which is nobody's app
        RemoteKeys.live?.shown()?.let { return if (it in homes || it == ASKS && home() == ASKS) HomeKeeper.Front.LAUNCHER else HomeKeeper.Front.APP }
        // without the key service Android tells an app of its own tasks alone, and up to Android 11 of the home screen's too, the last one used first
        @Suppress("DEPRECATION")
        val first = runCatching { ctx.getSystemService(ActivityManager::class.java).getRunningTasks(1).firstOrNull()?.topActivity?.packageName }.getOrNull()
        return if (first != null && first in homes) HomeKeeper.Front.LAUNCHER
        else if (first == ctx.packageName && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) HomeKeeper.Front.APP else HomeKeeper.Front.UNKNOWN
    }

    /** Out to the box's own home screen. Kashi comes back when it is opened, when a phone presses Home, and with the next start of the box. */
    fun leave(by: Context? = null): Words? {
        val there = otherHome() ?: return Words("این باکس صفحه‌ی خانه‌ی دیگری ندارد. از «تنظیمات تلویزیون» برو.", "This box has no other home screen. Go through “TV settings”.")
        Kashi.left = true
        parts.starts.answer()                                   // nor asked whether it is to be the home screen
        return start(Intent(HOME).setComponent(there), by)?.also { Kashi.left = false }
    }

    /**
     * Our own screen before all else. [sure]: true only once it is there, as Android drops a start it does not allow without a word.
     * [once]: where a slow box showed it late and something is over it again, the next way does not go over that.
     */
    private fun goHome(sure: Boolean = false, once: Boolean = false): Boolean {
        rouse()
        if (HomeActivity.live != null) return true
        val before = HomeActivity.comes
        // where another launcher came over the chosen one, Android 11 and later may let that one back by itself
        val from = starter() ?: ctx.takeIf { sure && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && isHome() }
        val way = if (RemoteKeys.live != null) "keys" else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) "free" else if (Settings.canDrawOverlays(ctx)) "over" else "home"
        val there = (from != null && start(HomeActivity.intent(ctx, way), from) == null && (!sure || shows())) || once && HomeActivity.comes != before || byShell()
        late = if (there) null else before to SystemClock.elapsedRealtime()
        return there
    }

    /** Our own screen was asked for and did not come in time; how often it had come until then, and when that was. */
    @Volatile private var late: Pair<Int, Long>? = null

    /**
     * Something else has the TV, and is to have it back. That is not so of Android's own pictures over Kashi's home, nor of a TV that was
     * only just switched on; and it still is where a slow box brought our screen over it after all.
     */
    fun covered(): Boolean {
        if (power.isInteractive) {
            val dreamt = Kashi.dreams; rouse()
            for (i in 1..10) { if (HomeActivity.live != null || !dreamt && !parts.inFront) break; Thread.sleep(200) }
        }
        return !stays() || late?.let { (comes, at) -> HomeActivity.comes == comes + 1 && HomeActivity.touched < at && SystemClock.elapsedRealtime() - at < 60_000 } == true
    }

    /** Our own screen is there, and not on its way out: while another app opens over it, it is told of that a moment late. */
    fun stays(): Boolean = HomeActivity.live != null && run { Thread.sleep(600); HomeActivity.live != null }

    /** Somebody would miss it if something else came: it plays, or was left for a moment. */
    fun busy(): Boolean = audio.isMusicActive || if (stays()) parts.cinema.player.show.value != null else onTv.busy()

    /** That channel is on already. */
    fun isOn(channel: String): Boolean = HomeActivity.live == null && live.now().let { it.optBoolean("open") && it.optString("state") == Heard.PLAYING && it.optJSONObject("channel")?.optString("id") == channel }

    /** What is on, as far as it could be brought back after a power cut. */
    fun what(): Last.On? = parts.cinema.player.show.value?.let { s ->
        if (parts.cinema.player.now.value.ended) null else if (s.id.isNotEmpty()) Last.On(Daily.FILM, s.id, s.title) else s.file?.let { Last.On(Last.FILE, it.path, s.title) }
    } ?: if (HomeActivity.live != null) null else onTv.whole()

    /** Android's own pictures for an idle TV lie over every app, and what comes now is to be seen. */
    private fun rouse() {
        if (!Kashi.dreams) return
        val here = Looper.myLooper() == Looper.getMainLooper()
        if (!here && parts.shell.known) parts.shell.output("input keyevent ${KeyEvent.KEYCODE_WAKEUP}", 6)
        if (Kashi.dreams) wake()
        if (!here) repeat(15) { if (!Kashi.dreams) return; Thread.sleep(200) }
    }

    /** What an app may do by itself; a newer Android does not listen to every app. */
    @Suppress("DEPRECATION")
    fun wake() { runCatching { power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "kashi:wake").acquire(3_000) } }

    /** The same for what is to be seen on it. Null: it is there. */
    fun toFront(once: Boolean = false): String? = if (goHome(sure = true, once)) null else NOT_ALLOWED.toString()
    fun view(i: Intent): String? = start(i)?.toString()

    private fun shows(): Boolean {
        repeat(20) { if (HomeActivity.live != null) return true; Thread.sleep(200) }
        return false
    }

    /**
     * From Android 10 a service may not open a screen over another app — unless it is the key
     * service, our own screen is the one showing, or the app may draw over others.
     */
    private fun starter(): Context? = RemoteKeys.live ?: HomeActivity.live ?: ctx.takeIf { mayOpen() }
    fun mayOpen() = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || Settings.canDrawOverlays(ctx)

    /** Brings our own screen up as a computer on the box's ADB would: that is let through from anywhere. Not for the main thread, which that screen needs. */
    private fun byShell(): Boolean = Looper.myLooper() != Looper.getMainLooper() &&
        parts.shell.output("am start -n ${ctx.packageName}/.HomeActivity --es ${HomeActivity.BY} adb", 5) != null && shows()

    private fun start(i: Intent, by: Context? = null): Words? {
        // what is locked has a screen of its own there, and for a phone this ends here
        if (!parts.lock.lets(parts.lock.of(i)) { start(Intent(i))?.toString() }) return null
        val from = by ?: starter() ?: (if (byShell()) HomeActivity.live else null) ?: return NOT_ALLOWED
        return try {
            val at = SystemClock.elapsedRealtime()
            RemoteKeys.opened = at
            from.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            if (i.component?.className != HomeActivity::class.java.name) { Kashi.used = true; Kashi.shut.value = null }
            comesUp(i, at)
            null
        } catch (e: Exception) { Words("برنامه‌ای برای باز کردن این پیدا نشد", "No app was found that opens this") }
    }

    /**
     * An app that hung while it was away shows nothing however often it is opened (Hung): it is ended and opened anew. That one has
     * then only just started, so this happens once for each opening. Only over ADB can it be seen and done.
     */
    private fun comesUp(i: Intent, at: Long) {
        val pkg = (i.`package` ?: i.component?.packageName)?.takeIf { it != ctx.packageName && Api.APP.matches(it) } ?: return
        if (!parts.shell.known) return
        thread(name = "hung", isDaemon = true) {
            for (ms in Hung.LOOKS) {
                Thread.sleep(ms)
                if (RemoteKeys.opened != at || !power.isInteractive) return@thread           // something else was opened, or the TV sleeps
                val said = parts.shell.output(Hung.ask(pkg), 5) ?: return@thread
                if (!Hung.says(said, pkg, SystemClock.elapsedRealtime() - at)) return@thread
            }
            if (RemoteKeys.opened != at || pkg in launchers() || parts.shell.output("am force-stop $pkg", 8) == null) return@thread
            Log.w("Kashi", "$pkg hung: opened anew")
            start(Intent(i))
        }
    }

    // ---- VPN (IRNetFree)

    private fun hasConfig(): Boolean = Kashi.onMain { Store.get(ctx).selectionResolves() }

    override fun vpn(on: Boolean): String? {
        if (!on) {
            parts.vpnWanted = false; servers.stop()
            return Kashi.onMain { XrayVpnService.disconnect(ctx) }?.let { Discreet.text(it) }
        }
        if (!hasConfig()) return tx("هنوز کانفیگی اضافه نشده", "No config has been added yet")
        parts.vpnWanted = true
        if (VpnService.prepare(ctx) != null) {
            return (askConsent() ?: CONSENT).toString()
        }
        val state = VpnState.state.value                // the word of this moment: the keeper goes on from here
        if (state == ConnState.CONNECTED || state == ConnState.CONNECTING) return null
        return connect()
    }

    fun askConsent(): Words? = start(Intent(ctx, HomeActivity::class.java).putExtra(HomeActivity.ASK_VPN, true))

    override fun vpnUp(seconds: Int): Boolean {
        repeat(seconds * 2) { if (VpnState.state.value == ConnState.CONNECTED) return true; Thread.sleep(500) }
        return VpnState.state.value == ConnState.CONNECTED
    }

    fun connect(): String? = Kashi.onMain {
        // with this Android takes Kashi for the one whose VPN is to come, and ends another's
        if (VpnService.prepare(ctx) != null) return@onMain tx("اندروید هنوز اجازه‌ی وی‌پی‌ان را نداده", "Android has not allowed the VPN yet")
        try { XrayVpnService.connect(ctx, Store.get(ctx)); null } catch (e: Exception) { Discreet.text(e.message.orEmpty()).ifEmpty { tx("وصل نشد", "It did not connect") } }
    }

    /** IRNetFree's own import: it shows what the link holds on the TV and asks there before it adds anything. */
    override fun vpnImport(text: String): Boolean {
        val link = "irnetfree://import/" + Uri.encode(text)
        if (DeepLink.parse(link) == null) return false
        return start(vpnScreen().setAction(Intent.ACTION_VIEW).setData(Uri.parse(link))) == null
    }

    /**
     * IRNetFree's own screen. It asks GitHub once a day for a newer IRNetFree and would take Kashi's
     * version for its own: every release would look newer, and its APK installs as a second app.
     * Marked as just asked, it does not ask. A newer VPN comes with a newer Kashi.
     */
    private fun vpnScreen(): Intent {
        Kashi.onMain { Store.get(ctx).updateCheckedAt = System.currentTimeMillis() }
        return Intent(ctx, MainActivity::class.java)
    }

    override fun vpnBypass(pkg: String, bypass: Boolean) {
        Kashi.onMain {
            Store.get(ctx).updateSettings {
                val (mode, apps) = Bypass.set(it.perAppMode, it.perApps, pkg, bypass)
                it.copy(perAppMode = mode, perApps = apps)
            }
        }
        // the app list is read when the tunnel is made: a connect onto a live one switches it in place
        if (VpnState.state.value == ConnState.CONNECTED) connect()
    }

    // ---- home

    override fun tiles(): List<Tile> = Tile.there(Kashi.tiles.value, Kashi.apps.value)
    override fun saveTiles(tiles: List<Tile>) = parts.saveTiles(tiles)
    override var theme: Int
        get() = parts.theme.value
        set(value) { parts.saveTheme(value) }
    override var letters: Int
        get() = Kashi.letters.value
        set(value) { parts.saveLetters(value) }
    override var language: String
        get() = Tongue.tv.value
        set(value) { parts.speak(value) }

    // ---- messages and reminders

    /** A reminder with no way onto the TV yet, or put aside unseen by a message: it is on the home screen as soon as that shows, and is tried again. */
    @Volatile private var waiting: Kashi.Message? = null
    private var tried = 0L
    /** Since when a message of the family keeps [waiting] from the TV; 0: none does. */
    private var held = 0L

    override fun message(from: String, text: String, ring: Boolean): String? = say(Kashi.Message(from, text, ring))

    override fun remind(r: Reminders.Reminder): String? {
        val m = message(r)
        say(m)?.let { return it }
        shown(m, Reminders.LATE)
        return null
    }

    private fun message(r: Reminders.Reminder) = Kashi.Message("", r.text, ring = true, r.id, parts.clock.ms())

    /** Over whatever is on the TV, this moment. What cannot come there is not left lying, to appear hours later unasked. */
    @Synchronized private fun say(m: Kashi.Message): String? {
        val before = Kashi.message.value
        val looked = HomeActivity.live != null
        m.over = covered() || before?.over == true
        Kashi.message.value = m
        if (!goHome(sure = true)) {
            Kashi.message.compareAndSet(m, before)
            return if (power.isInteractive) tx("روی تلویزیون نیامد. در گوشی «بیشتر» و بعد «دسترسی‌ها» را ببین، یا با کنترل تلویزیون برو به خانه.", "It did not come up on the TV. On the phone look at “More”, then “Permissions”, or go Home with the TV’s remote.")
            else tx("تلویزیون خاموش است. روشن که شد دوباره بفرست.", "The TV is off. Send it again once it is on.")
        }
        if (before?.reminder != null && before.reminder != m.reminder) waiting = before
        else if (waiting?.reminder == m.reminder) waiting = null
        // one left there unseen stays for when the TV has nothing else on; taken from somebody's eyes, it is the next again
        if (looked && before?.mail != null && before.mail.id != m.mail?.id) parts.mail.wait(before.mail.id)
        return null
    }

    /**
     * Called every few seconds. One at a time: what is on the screen and not seen yet is not written over. But what the family said may stay there
     * for hours with nobody in the room, and a medicine has its hour: with the time that message takes over, the reminder comes before it.
     */
    @Synchronized fun remind() {
        if (parts.clock.ms() < BuildConfig.BUILT_AT) return
        val on = Kashi.message.value                // before [waiting]: see seen()
        val covered = HomeActivity.live == null     // one that was left there unseen holds up no other
        if (waiting == null && (on == null || covered || on.mail != null)) waiting = clock().let { (day, minute) -> parts.reminders.due(day, minute) }?.let { message(it) }
        val m = waiting ?: return run { held = 0 }
        if (on !== m) {
            if (on != null && !covered) {
                val mail = on.mail ?: return
                val t = SystemClock.elapsedRealtime()
                if (held == 0L) held = t
                if (t - held < minOf(mail.seconds * 1000L + 2 * 60_000, 30 * 60_000L)) return
                m.over = on.over
            }
            if (!Kashi.message.compareAndSet(on, m)) return
            if (!covered) on?.mail?.let { parts.mail.wait(it.id) }           // and comes again after it
        }
        held = 0
        val over = covered()
        if (over && HomeActivity.live != null) m.over = true
        else if (over) {
            val now = SystemClock.elapsedRealtime()
            if (now - tried < 20_000 || !power.isInteractive) return
            tried = now
            m.over = true
            if (!goHome(sure = true)) { m.over = false; return }
        }
        shown(m, Int.MAX_VALUE)
        waiting = null
    }

    // ---- voices and videos of the family

    override val voice: Voice get() = parts.mail
    override val daily: Programs get() = parts.daily
    init { parts.mail.changed = { thread(name = "voice") { runCatching { speak(now = true) }.onFailure { Log.w("Kashi", "speak", it) } } } }
    private var spoke = 0L
    /** The last one found no way onto the TV. */
    @Volatile private var speechless = false

    /** What keeps the next one from the TV at this moment, or nothing. */
    fun noVoice(): String = if (!power.isInteractive) tx("تلویزیون خاموش است. روشن که شد خودش می‌آید.", "The TV is off. It comes by itself once the TV is on.")
        else if (speechless) tx("هنوز راهی به روی تلویزیون ندارد. در «بیشتر»، «دسترسی‌ها» را ببین. تا آن وقت، هر بار که تلویزیون به خانه برود می‌آید.", "It has no way onto the TV yet. Look at “More”, “Permissions”. Until then it comes whenever the TV goes Home.")
        else ""

    /** Called every few seconds, and [now], when something has become of one: the next that waits comes on the TV. One at a time, and after the reminders. */
    @Synchronized fun speak(now: Boolean = false) {
        parts.mail.sweep()
        Kashi.message.value?.let { m -> if (m.mail != null && parts.mail.find(m.mail.id) == null) hide(m) }           // its sender took it back
        val on = Kashi.message.value
        val live = HomeActivity.live != null
        // asked for once more while it is there: from its beginning
        if (live && on?.mail != null && parts.mail.find(on.mail.id)?.state == VoiceMail.State.WAITING) {
            if (Kashi.message.compareAndSet(on, Kashi.Message(on.mail).also { it.over = on.over })) parts.mail.shown(on.mail.id)
            return
        }
        if (waiting != null || on != null && live) return
        val next = parts.mail.next(idle = live && on == null && !Kashi.slides.value && parts.cinema.player.show.value == null) ?: return
        val t = SystemClock.elapsedRealtime()
        if (!power.isInteractive || !live && !now && t - spoke < 20_000) return
        spoke = t
        speechless = say(Kashi.Message(next)) != null
        if (!speechless) parts.mail.shown(next.id)
    }

    /** It is on the TV no more, and what it came over is there again. */
    private fun hide(m: Kashi.Message) {
        if (Kashi.message.compareAndSet(m, null) && m.over) Kashi.onMain { if (Kashi.message.value == null && !Kashi.slides.value && Kashi.calling.value == null && Kashi.asks.value == null) HomeActivity.live?.moveTaskToBack(true) }
    }

    /** «دیدم» was pressed. */
    fun seen(m: Kashi.Message) {
        if (m.mail != null) {
            parts.mail.seen(m.mail.id)
            if (parts.mail.find(m.mail.id)?.state == VoiceMail.State.SEEN) parts.care.seen(m.mail)
            // the next one follows at once, before the TV goes back to its film
            val next = if (waiting == null) parts.mail.next(idle = true) else null
            if (next != null && Kashi.message.compareAndSet(m, Kashi.Message(next).also { it.over = m.over })) return parts.mail.shown(next.id)
        }
        if (m.reminder != null) {
            if (waiting === m) { shown(m, Int.MAX_VALUE); waiting = null }
            parts.reminders.seen(m.reminder, clock().first, parts.clock.ms())
        }
        Kashi.message.compareAndSet(m, null)
    }

    // ---- «به من زنگ بزن»

    /** They are told now: [c] is what was asked on the TV. */
    fun call(c: Calling) {
        val sends = c.copy(step = Calling.Step.SENDS)
        Kashi.calling.value = sends
        thread(name = "call") {
            val told = runCatching { parts.care.call(sends) }.onFailure { Log.w("Kashi", "call: ${it.javaClass.simpleName}") }.getOrDefault(emptyList())
            Kashi.calling.compareAndSet(sends, sends.copy(step = Calling.Step.TOLD, told = told))
        }
    }

    /** Under a message: it was seen, and its sender alone is asked. */
    fun callBack(m: Kashi.Message) {
        call(Calling(m.mail?.phone ?: "", m.from, over = m.over))
        seen(m)
    }

    /** One of them calls now. Who waits for it hears so; nobody is taken away from another message for it. */
    fun answered(name: String) {
        val c = Kashi.calling.value
        if (c != null && HomeActivity.live != null) { Kashi.calling.value = c.copy(step = Calling.Step.ANSWERED, told = listOf(name)); return }
        if (Kashi.message.value != null && HomeActivity.live != null || !power.isInteractive) return
        thread(name = "call") { runCatching { say(Kashi.Message("", tx("$name الان زنگ می‌زند.", "$name is calling now."), ring = false, brief = true)) }.onFailure { Log.w("Kashi", "answered", it) } }
    }

    private fun shown(m: Kashi.Message, late: Int) = clock().let { (day, minute) -> parts.reminders.shown(m.reminder!!, day, minute, m.at, late) }

    private var lookAt = 0L
    private var nightAt = 600_000L

    /** Called every few seconds: a newer Kashi is looked for every three hours, sooner again where GitHub was not reached. */
    fun keepNew() {
        val t = SystemClock.elapsedRealtime()
        if (t >= lookAt && hasNetwork(ctx)) lookAt = t + if (installer.look()) 3 * 3_600_000L else 120_000L
        parts.news.follow()
        if (t >= nightAt) { nightAt = t + 600_000; if (parts.autoUpdate) nightly() }
    }

    /** Once a night, with nothing playing, the one that nobody answered about comes by itself. */
    private fun nightly() {
        val t = now()
        if (parts.news.quiet() || parts.clock.ms() < BuildConfig.BUILT_AT || t.hour !in 3..5 || audio.isMusicActive || parts.cinema.player.show.value != null) return
        val day = t.toLocalDate().toEpochDay()
        if (parts.lookedForNew != day && installer.updateQuietly()) parts.lookedForNew = day
    }

    private fun now(): ZonedDateTime = Instant.ofEpochMilli(parts.clock.ms()).atZone(parts.clock.zone)
    override fun clock(): Pair<Long, Int> = now().let { it.toLocalDate().toEpochDay() to it.hour * 60 + it.minute }

    override fun setClock(now: Long?, zone: String?): Boolean {
        if (zone == null && now != null && Math.abs(now - parts.clock.ms()) < 5_000) return true
        if (!parts.clock.set(now, zone)) return false
        parts.systemTime.apply(now, zone)
        return true
    }

    override fun wifi(): JSONObject = parts.wifi.json()
    override fun joinWifi(ssid: String, pass: String): String? = parts.wifi.join(ssid, pass)?.toString()
    override fun laterWifi(ssid: String, pass: String): String? = parts.wifi.later(ssid, pass)
    override fun forgetWifi(ssid: String): String? = parts.wifi.forget(ssid)

    override fun setup(what: String): String? = when (what) {
        "auto" -> parts.shell.connect(setUp = true)
        "files" -> askForFiles()
        else -> page(what)
    }?.toString()

    private fun page(what: String): Words? = when (what) {
        "keys", "now", "install" -> toPage(parts.access.page(what))
        // these two come before the automatic set-up, which cannot help here
        "dev" -> toPage(parts.access.page(what), no = Words("این تلویزیون آن صفحه را باز نمی‌کند. با کنترل برو به «تنظیمات»، بعد «درباره» (About)، و روی «Build» هفت بار بزن.", "This TV doesn’t open that page. With the remote go to “Settings”, then “About”, and press “Build” seven times."))
        "usb" -> toPage(parts.access.page(what), no = Words("این تلویزیون آن صفحه را باز نمی‌کند. با کنترل برو به «تنظیمات»، بعد «Developer options».", "This TV doesn’t open that page. With the remote go to “Settings”, then “Developer options”."))
        "home" -> if (wish() == HomeKeeper.Wish.OVER) askOver() else start(Intent(ctx, HomeActivity::class.java).putExtra(HomeActivity.ASK_HOME, true))
        "over" -> askOver()
        "vpn" -> if (!Access.vpn(ctx) && hasConfig()) askConsent() else start(vpnScreen())
        "settings" -> start(Intent(Settings.ACTION_SETTINGS))
        "wifi" -> start(Intent(Settings.ACTION_WIFI_SETTINGS))
        "clock" -> start(Intent(Settings.ACTION_DATE_SETTINGS))
        "leave" -> leave()
        // Android asks on the TV before it does so
        "remove" -> start(Intent(Intent.ACTION_DELETE, Uri.parse("package:${ctx.packageName}")))
        else -> Words("این تنظیم را نمی‌شناسم", "I don’t know this setting")
    }

    override val films: Shelf get() = parts.cinema
    override val live = LiveTv(ctx) { openApp(LiveWay.PKG) }
    override fun vodAt(url: String): String? = parts.filmApp.at(url).also { if (it == null) parts.sawFilmApp() }
    override val youtube = Tube(ctx, ::openLink)
    override val servers = VpnServers(ctx, parts)
    override val cabinet by lazy { FileCabinet(ctx, parts) }
    override val backup = BackupBox(ctx, parts)
    override val care: Care get() = parts.care
    override val lock: Guard get() = parts.lock

    private val onTv = OnTv(ctx, parts, live, ::nameOf)
    override fun now(what: String, ms: Long, pkg: String): String? = if (what == "pause" || parts.lock.lets(parts.lock.of(pkg)) { null }) onTv.act(what, ms, pkg) else null
    /** The app on the TV beside Kashi's own screen, waited for; null: none, or it is not known. */
    fun there(): String? = onTv.there()
    /** The app that plays, seen or not. */
    fun plays(): String? = onTv.plays()
    override fun access(): JSONObject = parts.access.json()

    override fun usage(): JSONObject? = parts.usage.told()?.json(::nameOf)
    /** What is on, for what the box has just used. Another home screen, or a window of Android's own, is nothing one would name. */
    fun uses(): String {
        if (parts.cinema.player.show.value?.let { it.file == null } == true) return Usage.FILMS
        val pkg = onTv.user()
        return if (pkg == LiveWay.PKG) Usage.LIVE else pkg?.takeIf { p -> Kashi.apps.value?.any { it.first == p } == true } ?: Usage.REST
    }

    /** As the TV's list of apps has it. */
    fun nameOf(pkg: String): String = if (pkg == ctx.packageName) tx("کاشی", "Kashi")
        else Kashi.apps.value?.firstOrNull { it.first == pkg }?.let { Tile.appName(pkg, it.second) } ?: runCatching { pm.getApplicationInfo(pkg, 0).loadLabel(pm).toString() }.getOrDefault(tx("یک برنامه‌ی دیگر", "Another app"))

    /** The files that are not Kashi's: by the box's own ADB, else asked for on the TV. */
    private fun askForFiles(): Words? {
        if (parts.cinema.places.may() || (Looper.myLooper() != Looper.getMainLooper() && parts.cinema.places.allow())) return null
        if (Build.VERSION.SDK_INT < 30) return start(Intent(ctx, HomeActivity::class.java).putExtra(HomeActivity.ASK_FILES, true))
        val me = Uri.parse("package:${ctx.packageName}")
        // not every TV has the first two
        return start(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, me))
            ?.let { start(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) }?.let { start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me)) }
    }

    override fun install(url: String): String? = installer.url(url)
    override fun installFile(apk: InputStream, size: Long): String? = installer.file(apk, size)
    override fun update(): String? = installer.update()
    override fun updateLater() { installer.forget(); parts.news.later() }
    override fun autoUpdate(on: Boolean) { parts.autoUpdate = on }

    /** What helps to find a fault, for «کپی گزارش»; nothing that is this home's own: no names, addresses, links or keys. */
    override fun about(): JSONObject {
        val ram = ActivityManager.MemoryInfo().also { ctx.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
        val disk = StatFs(ctx.filesDir.path)
        val screen = parts.screen.size
        return JSONObject().put("maker", Build.MANUFACTURER).put("model", Build.MODEL).put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT)
            .put("abis", JSONArray(Build.SUPPORTED_ABIS)).put("bits", if (Process.is64Bit()) 64 else 32)
            .put("ram", ram.totalMem).put("ramFree", ram.availMem).put("disk", disk.totalBytes).put("diskFree", disk.availableBytes)
            .put("picture", "${screen.x}×${screen.y}").put("up", SystemClock.elapsedRealtime())
            .put("cable", parts.wifi.wired()).put("wifi", parts.wifi.wireless()).put("wifiHand", parts.wifi.how())
            .put("adb", parts.shell.how).put("keys", RemoteKeys.live != null).put("now", NowListener.given(ctx)).put("heals", parts.access.heals)
            .put("home", isHome()).put("over", Settings.canDrawOverlays(ctx)).put("files", parts.cinema.places.may())
            .put("installs", pm.canRequestPackageInstalls()).put("clockOk", System.currentTimeMillis() >= BuildConfig.BUILT_AT)
            .put("vpn", VpnState.state.value.name.lowercase()).put("relay", if (parts.place == null) "none" else if (parts.away.up) "up" else "down")
            .put("usage", parts.usage.how).put("start", parts.starts.json()).put("homes", JSONArray(otherHomes().map { JSONObject().put("pkg", it.activityInfo.packageName).put("above", it.priority > 0) }))
    }

    override fun photos(): List<String> = parts.photos.list()
    override fun photo(name: String, small: Boolean): ByteArray? = parts.photos.bytes(name, small)
    override fun addPhoto(jpeg: ByteArray): String? = parts.photos.add(jpeg)
    override fun removePhoto(name: String): Boolean = parts.photos.remove(name)
    override fun showPhotos(): String? {
        if (parts.photos.list().isEmpty()) return tx("هنوز عکسی فرستاده نشده", "No photos have been sent yet")
        Kashi.message.value = null
        Kashi.onMain { parts.cinema.run { player.close(); picture.value = null } }
        Kashi.slides.value = true
        if (goHome(sure = true)) return null
        Kashi.slides.value = false
        return NOT_ALLOWED.toString()
    }

    override fun away(url: String, key: String): String? {
        val place = if (url.isEmpty()) null else Away.Place(url, key)
        if (place != null) parts.away.check(place)?.let { return it }
        val before = parts.place
        parts.place = place
        if (place != before) parts.away.leave()
        // the one it was with would miss it, and tell the phones so
        if (before != null && before.url != place?.url) thread(name = "care") { runCatching { parts.away.watch(before, 0, emptyList()) } }
        return null
    }

    companion object {
        val CONSENT = Words("روی تلویزیون یک بار «تأیید» را بزن", "Press “OK” on the TV once")
        private val NOT_ALLOWED = Words("اول اجازه‌ی دکمه‌ها را روی تلویزیون بده، یا با کنترل برو به خانه", "First allow the buttons on the TV, or go Home with the remote")
        private val NO_PAGE = Words("این تلویزیون صفحه‌ای برای این کار ندارد. در گوشی، «بیشتر» و بعد «دسترسی‌ها»، «همه را بده» همین را درست می‌کند.", "This TV has no page for this. On the phone, “More”, then “Permissions”, “Allow all” does the same.")
        private val HOME = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        /** The package of Android's own question, which app to take. */
        private const val ASKS = "android"
        private val CODES = mapOf(Key.UP to KeyEvent.KEYCODE_DPAD_UP, Key.DOWN to KeyEvent.KEYCODE_DPAD_DOWN, Key.LEFT to KeyEvent.KEYCODE_DPAD_LEFT,
            Key.RIGHT to KeyEvent.KEYCODE_DPAD_RIGHT, Key.OK to KeyEvent.KEYCODE_DPAD_CENTER, Key.BACK to KeyEvent.KEYCODE_BACK)
        private val YOUTUBE = listOf("org.smarttube.stable", "com.teamsmart.videomanager.tv", "com.google.android.youtube.tv", "com.google.android.youtube")

        /** A real network under any VPN. "Validated" is not asked for: Google's check behind it fails on a filtered line. */
        @Suppress("DEPRECATION")
        fun hasNetwork(ctx: Context): Boolean {
            val cm = ctx.getSystemService(ConnectivityManager::class.java)
            return cm.allNetworks.any { n ->
                val c = cm.getNetworkCapabilities(n)
                c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            }
        }
    }
}
