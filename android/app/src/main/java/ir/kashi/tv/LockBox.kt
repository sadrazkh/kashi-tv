package ir.kashi.tv

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.AudioManager
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.KeyEvent
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * The [Lock] on this box. Whatever Kashi opens asks here first ([lets]); what is opened past Kashi, with the box's own launcher or a key of its
 * remote, is seen by [look] and taken off. What is shut has a screen on the TV ([Shut], LockScreen), and the grown-ups' phones are asked for leave.
 */
class LockBox(private val ctx: Context, private val parts: Kashi.Parts, prefs: SharedPreferences, boot: String) : Guard {
    override val lock = Lock(prefs.getString("lock", null), { prefs.edit().putString("lock", it).commit() }, boot, BuildConfig.BUILT_AT,      // the power may go the next moment
        parts.clock::ms, { parts.clock.zone }, SystemClock::elapsedRealtime)
    private val power = ctx.getSystemService(PowerManager::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private val pen = Executors.newSingleThreadExecutor()

    /** Somebody asks for a leave: with a [phone] of their own, or, where that is empty, before the TV. */
    private class Ask(val id: String, val of: String, val why: Lock.Why, val phone: String, val name: String, val at: Long)
    @Volatile private var wants: Ask? = null
    /** What became of the last one, for the phone it came from. */
    private class Said(val id: String, val phone: String, val yes: Boolean, val at: Long)
    @Volatile private var said: Said? = null
    private var told: Pair<Long, List<String>> = 0L to emptyList()

    // ---- what the lock calls things

    private val settings by lazy {
        RemoteKeys.SETTINGS + listOf(Settings.ACTION_SETTINGS, Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS).mapNotNull { Intent(it).resolveActivity(ctx.packageManager)?.packageName } - "android" - ctx.packageName
    }

    /**
     * An app in front; null: nothing the lock is about. So are Android's questions, the keyboards and the home screens, none of which is in
     * the TV's list of apps, or is one to be without.
     */
    fun of(pkg: String): String? = when {
        pkg in settings -> Lock.SETTINGS
        pkg in lock.apps -> pkg
        Kashi.apps.value?.any { it.first == pkg } == true && pkg !in parts.box.launchers() -> pkg
        else -> null
    }

    /** What an intent of Kashi's opens. */
    fun of(i: Intent): String? {
        val c = i.component; val does = i.action.orEmpty()
        if (c?.packageName == ctx.packageName) return when (c.className) {
            ir.kashi.live.MainActivity::class.java.name -> LiveWay.PKG
            parts.filmApp.intent.component?.className -> FilmApp.PKG
            else -> null
        }
        // another home screen leads to every app, and past Kashi
        if (does.startsWith("android.settings.") || does == Intent.ACTION_DELETE || c != null && i.hasCategory(Intent.CATEGORY_HOME)) return Lock.SETTINGS
        return (i.`package` ?: c?.packageName ?: i.resolveActivity(ctx.packageManager)?.packageName)?.let(::of)
    }

    private fun label(of: String) = when (of) {
        Lock.SETTINGS -> tx("تنظیمات تلویزیون", "TV settings")
        Lock.FILMS -> tx("فیلم‌ها و فایل‌ها", "Films and files")
        Lock.ALL -> tx("تلویزیون", "The TV")
        else -> parts.box.nameOf(of)
    }

    // ---- before something opens

    /** Whether [of] may come on the TV now. If not, the one who asked is told: a phone by a [Locked], and who sits there by the TV. [again]: does once more what was wanted. */
    fun lets(of: String?, again: () -> String?): Boolean {
        val why = lock.why(of ?: return true) ?: return true
        when (Asker.now) {
            // what the family has put there for its hour is meant to come
            Asker.FAMILY -> { lock.leave(of, FAMILY_MINUTES); return true }
            Asker.PHONE -> throw Locked(of, label(of), why)
            else -> show(Shut(id(), of, label(of), why, again = again))
        }
        return false
    }

    /** One that stands there for the same already keeps what it has come to. */
    private fun show(s: Shut) { if (Kashi.shut.value?.let { it.of == s.of && it.step != Shut.Step.NO } != true) Kashi.shut.value = s }
    private fun id() = UUID.randomUUID().toString()

    // ---- while something is there

    /** The screen that spoke up last: whose it is, and its class. */
    @Volatile private var page: Pair<String, String>? = null
    private val soon = AtomicBoolean()
    private var last = 0L
    private var warned = 0

    /** The key service hears of each screen that comes. What it says of itself may be a moment ahead of what is there. */
    fun saw(pkg: String, screen: String) {
        if (pkg == "com.android.systemui") return
        page = pkg to screen
        if (!lock.on || !soon.compareAndSet(false, true)) return
        pen.execute { for (ms in longArrayOf(150, 450)) { Thread.sleep(ms); soon.set(false); runCatching(::look).onFailure { Log.w(TAG, "lock", it) } } }
    }

    /** Every few seconds, and with each screen that comes: counts the time, and takes off what may not be there any more. */
    @Synchronized fun look() {
        val t = SystemClock.elapsedRealtime(); val gone = (t - last).coerceIn(0, 10_000); last = t
        if (wants?.let { t - it.at > ASK_MS } == true) wants = null
        Kashi.shut.value?.let { if (lock.why(it.of) == null) Kashi.shut.compareAndSet(it, null) }           // its hour has come, or the lock is off
        if (!lock.on || !power.isInteractive || Kashi.dreams) return
        val own = HomeActivity.live != null
        val pkg = if (own) null else parts.box.there()
        val of = if (own) Lock.FILMS.takeIf { parts.cinema.run { player.show.value != null || screen.value != null || picture.value != null } } else if (pkg != null && removes(pkg)) Lock.SETTINGS else pkg?.let(::of)
        if (of == null) {
            if (own) sounds()
            else if (Kashi.left && pkg in parts.box.launchers() && lock.why(Lock.SETTINGS) != null) { Kashi.left = false; parts.box.toFront() }
            return
        }
        if (of == Lock.SETTINGS && starts(pkg!!)) return
        if (of != Lock.SETTINGS && Kashi.shut.value == null && (!own || parts.cinema.player.show.value != null)) lock.spend(gone)
        val why = lock.why(of) ?: return warn(of)
        show(Shut(id(), of, label(of), why, over = true))
        if (pkg == null) return                                 // Kashi's own stands under it, and waits
        if (parts.box.toFront() != null) Log.w(TAG, "lock: no way onto the TV")
        hush(pkg)
    }

    /** «حذف برنامه» of Android's installer. */
    private fun removes(pkg: String) = page?.let { it.first == pkg && "Uninstall" in it.second } == true
    /** While Android starts, a page of its settings stands in for the home screen. */
    private fun starts(pkg: String) = page?.takeIf { it.first == pkg }?.let { "FallbackHome" in it.second } ?: (SystemClock.elapsedRealtime() < 180_000)

    /** It may go on behind Kashi's screen. Ended, it is not there to go back to. */
    private fun hush(pkg: String) {
        for (i in 1..8) { if (!audio.isMusicActive) return; Thread.sleep(250) }
        if (pkg != LiveWay.PKG && pkg != FilmApp.PKG && Api.APP.matches(pkg) && pkg !in settings && parts.shell.known && parts.shell.output("am force-stop $pkg", 8) != null)
            Kashi.shut.value?.let { if (it.of == pkg) Kashi.shut.compareAndSet(it, it.copy(over = false, again = { parts.box.openApp(pkg) })) }
        else for (a in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) audio.dispatchMediaKeyEvent(KeyEvent(a, KeyEvent.KEYCODE_MEDIA_PAUSE))
    }

    /** The play key of a remote wakes what was left behind the tiles, too: to be heard it needs no screen. */
    private fun sounds() {
        if (!audio.isMusicActive || Kashi.message.value != null || Kashi.calling.value != null) return
        val pkg = parts.box.plays() ?: return
        if (of(pkg)?.let(lock::why) != null) hush(pkg)
    }

    /** Nobody is to be torn out of a film without a word. */
    private fun warn(of: String) {
        val ms = lock.endsIn(of) ?: run { warned = 0; return }
        if (ms > WARN[0] * 60_000L) { warned = 0; return }
        val at = WARN.last { ms <= it * 60_000L }
        if (warned == at) return
        warned = at
        val m = Names.digits((ms + 59_999) / 60_000)
        RemoteKeys.live?.line(tx("$m دقیقه‌ی دیگر تمام می‌شود", if (m == Names.digits(1)) "One more minute" else "$m more minutes"))
    }

    // ---- on its screen on the TV

    /** «برگرد», and when nobody does anything there. What is shut is not gone back to. */
    fun away(s: Shut) {
        if (!Kashi.shut.compareAndSet(s, null)) return
        if (s.of == Lock.FILMS) Kashi.onMain { parts.cinema.run { player.close(); picture.value = null; screen.value = null } }
    }

    /** «از بزرگ‌تر اجازه بگیر» */
    fun ask(s: Shut) {
        val asks = s.copy(step = Shut.Step.ASKS)
        if (!Kashi.shut.compareAndSet(s, asks)) return
        thread(name = "lock") { Kashi.shut.compareAndSet(asks, asks.copy(step = Shut.Step.ASKED, told = want(Ask(s.id, s.of, s.why, "", "", SystemClock.elapsedRealtime())))) }
    }

    /** Up to 10 seconds. The names of those who were reached. */
    private fun want(a: Ask): List<String> = synchronized(pen) {
        wants = a
        // whoever presses it again and again is heard once
        if (told.first > 0 && a.at - told.first < 30_000) return told.second
        val names = runCatching { parts.care.tell(Note.asks(a.name, a.why) { label(a.of) }) { !lock.isKid(it) } }.onFailure { Log.w(TAG, "lock: ${it.javaClass.simpleName}") }.getOrDefault(emptyList())
        names.also { told = a.at to it }
    }

    /** It may: what stands there as shut goes on. */
    private fun goOn(s: Shut) {
        if (!Kashi.shut.compareAndSet(s, null)) return
        if (s.of == Lock.FILMS && s.over) return
        if (!s.over) { thread(name = "lock") { runCatching { s.again?.invoke() }.onFailure { Log.w(TAG, "lock", it) } }; return }
        Kashi.onMain { if (Kashi.message.value == null && Kashi.calling.value == null && Kashi.asks.value == null && !Kashi.slides.value) HomeActivity.live?.moveTaskToBack(true) }
    }

    // ---- what the phones ask for

    override fun brief(phone: String): JSONObject {
        val kid = lock.isKid(phone); val t = SystemClock.elapsedRealtime(); val a = wants?.takeIf { t - it.at <= ASK_MS }
        return JSONObject().put("on", lock.on).put("kid", kid).put("n", lock.n)
            .put("ask", if (kid || a == null) JSONObject.NULL else JSONObject().put("id", a.id).put("of", if (a.why == Lock.Why.APP) a.of else Lock.ALL).put("label", label(a.of)).put("why", a.why.name.lowercase()).put("by", a.name).put("ago", t - a.at))
            .put("said", said?.takeIf { it.phone == phone && t - it.at <= ASK_MS }?.let { JSONObject().put("id", it.id).put("yes", it.yes) } ?: JSONObject.NULL)
    }

    override fun all(): JSONObject = JSONObject().put("on", lock.on).put("pin", lock.hasPin).put("apps", JSONArray(lock.apps)).put("limit", lock.limit).put("used", lock.used() / 60_000)
        .put("hours", lock.hours?.let { JSONArray(listOf(it.first, it.second)) } ?: JSONObject.NULL).put("kids", JSONArray(lock.kids))
        .put("open", JSONArray(lock.open().map { JSONObject().put("of", it.of).put("label", label(it.of)).put("until", it.until) }))
        .put("keys", RemoteKeys.live != null).put("clock", parts.clock.ms() >= BuildConfig.BUILT_AT).put("n", lock.n)

    override fun set(o: JSONObject, by: String): String? {
        lock.set(o, parts.pairing.devices().map { it.id }.toSet(), by)?.let { return "$it" }
        if (lock.on) Kashi.left = false else { wants = null; Kashi.shut.value = null }
        pen.execute { runCatching(::look) }
        return null
    }

    override fun leave(of: String, minutes: Int) {
        lock.leave(of, minutes)
        wants?.let { if (lock.why(it.of) == null) { said = Said(it.id, it.phone, true, SystemClock.elapsedRealtime()); wants = null } }
        Kashi.shut.value?.let { if (lock.why(it.of) == null) goOn(it) }
    }

    override fun end(of: String): Boolean = lock.end(of).also { pen.execute { runCatching(::look) } }

    override fun no(id: String): String? {
        val a = wants?.takeIf { it.id == id } ?: return tx("این درخواست دیگر نیست", "This request is no longer there")
        said = Said(id, a.phone, false, SystemClock.elapsedRealtime()); wants = null
        Kashi.shut.value?.let { if (it.id == id) Kashi.shut.compareAndSet(it, it.copy(step = Shut.Step.NO)) }
        return null
    }

    override fun ask(of: String, phone: String, name: String): JSONObject {
        val why = lock.why(of) ?: return JSONObject().put("open", true)
        val a = Ask(id(), of, why, phone, name, SystemClock.elapsedRealtime())
        return JSONObject().put("id", a.id).put("told", JSONArray(want(a)))
    }

    /** One that was put on while the lock is on is no way round it. */
    fun installed(pkg: String) { if (Kashi.apps.value?.any { it.first == pkg } == true) lock.shutToo(pkg) }

    companion object {
        private const val TAG = "Kashi"
        private const val ASK_MS = 10 * 60_000L
        private const val FAMILY_MINUTES = 180
        /** So many minutes before the end it is said. */
        private val WARN = intArrayOf(5, 1)
    }
}
