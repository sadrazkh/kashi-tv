package ir.kashi.tv

import android.accessibilityservice.AccessibilityService
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.os.StatFs
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread

/**
 * Looking after the box from afar (docs/api.md): what happened to it ([News]), the phones that are told ([Pushes]), the relay that says it is gone
 * when it cannot itself ([Watch]), and what a phone may do about it. What is kept here is this one box's, and never in a backup.
 */
class CareBox(private val ctx: Context, private val parts: Kashi.Parts, boot: String) : Care {
    private val prefs = ctx.getSharedPreferences("care", Context.MODE_PRIVATE)
    private val power = ctx.getSystemService(PowerManager::class.java)
    private val alive = File(ctx.filesDir, "alive")
    private val news = News(prefs.getString("news", null), { prefs.edit().putString("news", it).commit() },           // the power may go the next moment
        runCatching { alive.readText().substringBefore('\u0000') }.getOrNull(), ::mark, boot, BuildConfig.BUILT_AT, parts.clock::ms, SystemClock::elapsedRealtime)
    private val rest = Rest(prefs.getString("sleeps", "") == "yes") { prefs.edit().putString("sleeps", if (it) "yes" else "").apply() }
        .apply { screen(power.isInteractive, SystemClock.elapsedRealtime()) }
    // each phone's keys are looked at on the way in, which is nothing to wait for at a start
    private val pushes by lazy { Pushes(prefs.getString("phones", null), { prefs.edit().putString("phones", it).apply() }, parts.clock::ms, SystemClock::elapsedRealtime, ::post) }
    private val watch = Watch(SystemClock::elapsedRealtime)
    private val calls = Calls(prefs.getString("calls", null), { prefs.edit().putString("calls", it).commit() }, BuildConfig.BUILT_AT, parts.clock::ms)

    /** Whether there is internet, null while nobody knows; since when, and when it was last looked for. */
    @Volatile private var net: Boolean? = null
    @Volatile private var online: Long? = null
    @Volatile private var looked = 0L

    /** Over the old one in its place, so that a sign each minute is one small block for the flash and not a file made anew. */
    private fun mark(text: String) {
        runCatching { RandomAccessFile(alive, "rw").use { f -> text.toByteArray().let { f.write(it.copyOf(maxOf(it.size, 512))) }; f.channel.force(false) } }
            .onFailure { Log.w(TAG, "sign: ${it.javaClass.simpleName}") }
    }

    private fun resting() = rest.now(SystemClock.elapsedRealtime())

    /** Every few seconds, with nothing in it that waits. */
    fun look() {
        val slept = rest.look(SystemClock.elapsedRealtime(), SystemClock.uptimeMillis())
        if (slept) { net = null; online = null; looked = 0L }
        news.look(net, if (parts.vpnWanted) VpnState.state.value == ConnState.CONNECTED else null, StatFs(ctx.filesDir.path).availableBytes, resting(), slept)
        pushes.only(parts.pairing.devices().map { it.id }.filter { !parts.lock.lock.isKid(it) })          // what the family is told is not for a child's phone
    }

    /** Every few seconds too, but for what goes over the internet and may take its time. */
    fun reach() {
        if (parts.away.up || looked == 0L || SystemClock.elapsedRealtime() - looked >= (if (net == true) 60_000 else 15_000)) {
            val there = parts.away.up || reaches(); val now = SystemClock.elapsedRealtime()
            online = if (there) online ?: now else null
            net = there; looked = now
        }
        relay()
        tell()
        pushes.work()
    }

    /** Android's own word for it depends on Google, which not every line lets through: somebody has to answer. */
    private fun reaches(): Boolean {
        if (!AndroidBox.hasNetwork(ctx)) return false
        val relay = parts.place?.let { runCatching { URL(it.url).run { host to (if (port > 0) port else defaultPort) } }.getOrNull() }
        return (listOfNotNull(relay) + SOMEBODY).any { (host, port) -> runCatching { Socket().use { it.connect(InetSocketAddress(host, port), 3_000) } }.isSuccess }
    }

    /** The relay is asked anew where anything about it is another. One at a time, and each finds out for itself what is to be asked. */
    private fun relay() {
        synchronized(watch) {
            val place = parts.place ?: return
            val away = parts.away
            if (!away.up || !away.watches || !news.right) return
            val after = if (news.leaving == News.RESTART) Watch.RESTARTS else if (news.leaving == News.OFF || resting()) 0L else Watch.AFTER
            val ask = Watch.Ask(away.greeted, after, pushes.n, news.moved)
            if (!watch.due(ask)) return
            try { watch.took(ask, away.watch(place, after, if (after == 0L) emptyList() else pushes.ready(Note.GONE))) }
            catch (e: Exception) { watch.missed(ask); Log.w(TAG, "relay: ${e.javaClass.simpleName}") }
        }
    }

    /** What the phones are told from here: with the internet there for a while, and the clock right, as the services refuse what is signed with a wrong one. */
    private fun tell() {
        val since = online ?: return
        if (!news.steady) return
        for (what in news.begun()) pushes.tell(if (what == News.VPN) Note.VPN else Note.FULL)
        // a box that has only just come back still shows what was due meanwhile: it is looked at first
        if (SystemClock.elapsedRealtime() > 30 * 60_000) parts.box.clock().let { (day, minute) ->
            for (r in parts.reminders.missed(day, minute, parts.clock.ms())) pushes.tell(Note.missed(r, there = r.shown >= if (minute >= r.minute) day else day - 1))
        }
        val there = SystemClock.elapsedRealtime() - since
        val away = parts.away
        // whether the phones were told that it is gone, only the relay knows
        val asks = parts.place != null && !(away.up && !away.watches) && !watch.knows(away.greeted)
        if (there < 30_000 || asks && there < 90_000) return
        val gone = watch.gone
        news.back(gone)?.let { pushes.tell(Note.back(it)) }
        if (gone != null) watch.gone = null
    }

    /** Whatever goes wrong with it is nobody's address or key in the log. */
    private fun post(s: Push.Send): Int {
        val c = URL(s.url).openConnection() as HttpsURLConnection
        try {
            c.connectTimeout = 7_000; c.readTimeout = 10_000; c.requestMethod = "POST"; c.doOutput = true; c.instanceFollowRedirects = false; c.useCaches = false
            for ((k, v) in s.headers) c.setRequestProperty(k, v)
            c.setFixedLengthStreamingMode(s.body.size)
            c.outputStream.use { it.write(s.body) }
            return c.responseCode.also { if (it !in 200..299) Log.w(TAG, "push: $it") }
        } finally { c.disconnect() }
    }

    /** Android says that the box is about to end, or that the picture went or came: there may be only a moment left for it. */
    fun heard(what: String?) {
        when (what) {
            Intent.ACTION_SHUTDOWN -> { news.leave(News.OFF, "", resting()); relay(); return }
            Intent.ACTION_SCREEN_OFF -> rest.screen(false, SystemClock.elapsedRealtime())
            Intent.ACTION_SCREEN_ON -> rest.screen(true, SystemClock.elapsedRealtime())
        }
        news.alive(resting())
        relay()
    }

    // ---- what the phones ask for

    override fun brief(): JSONObject = JSONObject().put("n", news.n).put("restart", parts.shell.known).put("sleep", parts.shell.known || locks())
    override val awake: Boolean get() = power.isInteractive
    private fun locks() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && RemoteKeys.live != null

    override fun all(phone: String): JSONObject = JSONObject().put("now", parts.clock.ms()).put("up", SystemClock.elapsedRealtime()).put("news", news.json())
        .put("push", pushes.has(phone)).put("watch", watches()).put("calls", calls.json(phone))

    private fun watches(): String = when {
        parts.place == null -> "none"
        !parts.away.up -> "lost"
        !parts.away.watches -> "old"
        else -> if (watch.failing || !news.right) "lost" else "on"
    }

    override fun push(to: Push.Sub): String? =
        if (!news.right) tx("ساعت باکس هنوز درست نیست. چند دقیقه‌ی دیگر دوباره بزن.", "The box’s clock is not right yet. Try again in a few minutes.") else pushes.add(to)
    override fun quiet(phone: String) = pushes.remove(phone)
    override fun speaks(phone: String, language: String) = pushes.speaks(phone, language)

    // ---- «به من زنگ بزن»

    override fun call(phone: String): JSONObject? = calls.open(phone)?.let { JSONObject().put("id", it.id).put("at", it.at).put("mine", it.to.isNotEmpty()) }
    /** When that was last said, if it was a moment ago; 0: it was not. */
    fun called(): Long = calls.lately(10 * 60_000)

    /** Somebody before the TV wants to be called. Up to 10 seconds. The names of the phones that were reached. */
    fun call(c: Calling): List<String> {
        val it = calls.ask(c.to)
        return tell(Note.call(mine = c.to.isNotEmpty()), it::isFor)
    }

    /** Told at once, up to 10 seconds. The names of the phones that were reached. */
    fun tell(note: Note, whom: (String) -> Boolean): List<String> {
        val took = pushes.atOnce(note, whom)
        return parts.pairing.devices().filter { d -> d.id in took }.map { d -> d.name }
    }

    override fun answer(id: String, phone: String, name: String): String? {
        val a = calls.answer(id, phone, name) ?: return tx("این درخواست دیگر نیست", "This request is no longer there")
        // its first yes came, and only the answer to it was lost
        if (!a.first && a.call.by == name) return null
        if (!a.first) return tx("${a.call.by} زودتر جواب داد", "${a.call.by} answered first")
        parts.box.answered(name)
        pushes.tell(Note.calls(name)) { it != phone && a.call.isFor(it) }
        return null
    }

    /** «دیدم» was pressed under it: whoever sent it is told. */
    fun seen(m: VoiceMail.Mail) = pushes.tell(Note.seen(m)) { it == m.phone }

    override fun restart(by: String): String? {
        if (parts.box.backup.leaves) return tx("پشتیبان دارد برمی‌گردد. کمی صبر کن.", "A backup is being restored. Wait a moment.")
        if (parts.box.installer.works) return tx("یک برنامه دارد نصب می‌شود. تمام که شد دوباره بزن.", "An app is being installed. Try again once it’s done.")
        if (parts.shell.output("echo here", 8)?.trim() != "here") return NO_ADB.toString()
        news.leave(News.RESTART, by, resting())
        thread(name = "restart") {
            // the phone has its answer first, and the relay waits longer this once. One that is slow is not waited for
            val asks = thread(name = "care") { runCatching { relay() } }
            Thread.sleep(2_000)
            asks.join(1_000)
            // Android 14 keeps what was allowed for half an hour in memory only, and this way it is not asked to write it
            parts.shell.output("appops write-settings; reboot || svc power reboot", 20)
        }
        return null
    }

    override fun close(pkg: String): String? {
        // these two are parts of Kashi, each with a process of its own
        if (pkg == FilmApp.PKG && parts.filmApp.given) parts.filmApp.end()
        else if (pkg == LiveWay.PKG) {
            for (p in ctx.getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty()) if (p.uid == Process.myUid() && p.pid != Process.myPid() && p.processName.endsWith(":live")) Process.killProcess(p.pid)
        } else {
            if (pkg == ctx.packageName || pkg in parts.box.launchers()) return tx("این یکی را نمی‌شود بست", "This one can’t be closed")
            if (!Api.APP.matches(pkg) || runCatching { ctx.packageManager.getApplicationInfo(pkg, 0) }.isFailure) return tx("این برنامه روی تلویزیون نصب نیست", "This app is not on the TV")
            // Twice: where a screen of an app that hangs was still to come, Android 9 starts the app anew in the moment it ends it, and that one stays behind with nothing to show
            if (parts.shell.output("am force-stop $pkg; sleep 0.3; am force-stop $pkg", 8) == null) return NO_ADB.toString()
        }
        parts.box.key(Key.HOME)
        return null
    }

    override fun power(on: Boolean): String? {
        if (awake == on) return null
        if (parts.shell.known && parts.shell.output("input keyevent ${if (on) KeyEvent.KEYCODE_WAKEUP else KeyEvent.KEYCODE_SLEEP}", 6) != null && turns(on)) return null
        if (on) parts.box.wake() else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) RemoteKeys.live?.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)
        return if (turns(on)) null
            else if (on) tx("از این‌جا بیدار نشد. با کنترل خود تلویزیون روشنش کن.", "It didn’t wake up from here. Turn it on with the TV’s own remote.")
            else tx("کاشی اجازه‌ی خواباندن این تلویزیون را ندارد. در گوشی «بیشتر» و بعد «دسترسی‌ها» را ببین.", "Kashi may not put this TV to sleep. On the phone look at “More”, then “Permissions”.")
    }

    private fun turns(on: Boolean): Boolean {
        repeat(15) { if (awake == on) return true; Thread.sleep(200) }
        return awake == on
    }

    private companion object {
        const val TAG = "Kashi"
        val SOMEBODY = listOf("1.1.1.1" to 443, "8.8.8.8" to 443, "github.com" to 443, "fcm.googleapis.com" to 443)
        val NO_ADB = Words("این کار ADB می‌خواهد و باکس الان جواب نمی‌دهد. در گوشی «بیشتر» و بعد «دسترسی‌ها»، «همه را بده» را بزن.", "This needs ADB, and the box doesn’t answer there now. On the phone go to “More”, then “Permissions”, and press “Allow all”.")
    }
}
