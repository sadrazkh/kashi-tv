package ir.kashi.tv

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import java.io.File
import java.security.SecureRandom
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread

/** What the process has one of: the settings, the paired phones, and what the home screen shows. */
object Kashi {
    const val PORT = 8765

    /** [from]: the phone; empty with a [reminder], which is the one it is of. [ring]: with a sound, until it is seen. [at]: when it was made, by Kashi's clock. [mail]: what the phone keeps an eye on, and to be heard or watched where it has no [text]. [brief]: it goes by itself after a minute. */
    class Message(val from: String, val text: String, val ring: Boolean, val reminder: String? = null, val at: Long = 0, val mail: VoiceMail.Mail? = null, val brief: Boolean = false) {
        constructor(m: VoiceMail.Mail) : this(m.from, m.text, ring = m.text.isNotEmpty(), mail = m)
        /** It came over another app, which is gone back to after it. */
        @Volatile var over = false
    }

    val message = MutableStateFlow<Message?>(null)
    /** «به من زنگ بزن» is on the screen, or what came of it. */
    val calling = MutableStateFlow<Calling?>(null)
    /** What has its hour now, over everything but the family's words. */
    val asks = MutableStateFlow<Asking?>(null)
    /** What does not open without leave has its screen, in the place of what was wanted ([LockBox]). */
    val shut = MutableStateFlow<Shut?>(null)
    /** Android's own pictures for an idle TV are on. */
    @Volatile var dreams = false
    /** How large the TV writes ([Letters.SIZES]). */
    val letters = MutableStateFlow(0)
    val step = MutableStateFlow(VpnKeeper.Step.NOTHING)
    val tiles = MutableStateFlow<List<Tile>>(emptyList())
    /** Every app of the box, as (package, label): the same list on the TV and on the phones. Null until it is known. */
    val apps = MutableStateFlow<List<Pair<String, String>>?>(null)
    /** They are on the screen. */
    val allApps = MutableStateFlow(false)
    /** The VPN is wanted and Android's own question about it is not answered. */
    val consent = MutableStateFlow(false)
    /** The photos are on the screen. */
    val slides = MutableStateFlow(false)
    /** The ways out of Kashi are on the screen. */
    val leaving = MutableStateFlow(false)
    /**
     * Somebody went out to the box's own home screen: Home leads there too, until Kashi is opened again.
     * Not kept: after a power cut the TV is grandmother's again.
     */
    @Volatile var left = false
    /** Something else was opened with Kashi since the box was started: somebody is there. */
    @Volatile var used = false

    /** The box was started, or Kashi updated: [by] tells so, at this moment of [SystemClock.elapsedRealtime]. [quick]: it had only slept. [early]: Android itself has not said so yet. */
    class Start(val by: String, val at: Long, val quick: Boolean, val early: Boolean = false) {
        /** When Android said it, after an earlier sign: a launcher may come as late as after that. */
        @Volatile var heard = at
    }
    val start = MutableStateFlow<Start?>(null)

    /**
     * [by], one of our services that Android binds by itself, is there. At a start of the box it does that as soon as somebody could use
     * the box, and only then tells its apps of the start, one after the other. At any other time it means that somebody turned [by] on.
     */
    fun early(ctx: Context, by: String) {
        if (start.value != null || HomeActivity.comes > 0 || !of(ctx).starts.early) return
        told(by, early = true)
        runCatching { ControlService.start(ctx) }.onFailure { Log.w("Kashi", by, it) }          // BOOT_COMPLETED may, and does it then
    }

    fun told(by: String, early: Boolean = false) {
        val now = SystemClock.elapsedRealtime(); val before = start.value
        if (by == Intent.ACTION_BOOT_COMPLETED) {
            made?.starts?.booted(now)
            if (before != null && before.early) {                               // the same start, however long this took
                before.heard = now
                made?.run { thread(name = "access") { runCatching { access.started() } } }           // a box may take a permission back on its way here
                return
            }
        }
        if (before != null && now - before.heard < 120_000) return              // some boxes say it in two ways
        // the boxes that send one of these after a real start too have only just started this process
        val quick = by in BootReceiver.QUICK && now - Process.getStartElapsedRealtime() > 120_000
        if (quick) { left = false; used = false }
        start.value = Start(by, now, quick, early)
    }

    /** Why the question about the home screen led nowhere; null: it did not. */
    val homeTrouble = MutableStateFlow<Words?>(null)

    /** Back to the tiles, from whatever of ours is on the screen. */
    fun toTiles(parts: Parts) = onMain {
        asks.value?.let { parts.daily.end(it, Daily.NO, back = false) }
        shut.value = null; slides.value = false; leaving.value = false; allApps.value = false; calling.value = null
        parts.cinema.run { player.close(); picture.value = null; screen.value = null }
        parts.pairing.close(); parts.wifi.hotspot.open.value = false
    }

    @Volatile private var made: Parts? = null

    class Parts(ctx: Context) {
        private val prefs = ctx.getSharedPreferences("kashi", Context.MODE_PRIVATE)
        private val activeTheme = MutableStateFlow(
            prefs.getInt("theme", Api.DEFAULT_THEME).takeIf { it in Api.THEMES } ?: Api.DEFAULT_THEME
        )
        val theme = activeTheme.asStateFlow()

        /** Keep the saved and visible choices in step even when two phones change them at once. */
        @Synchronized fun saveTheme(id: Int) {
            require(id in Api.THEMES)
            prefs.edit().putInt("theme", id).commit()          // the power may go the next moment
            activeTheme.value = id
        }

        init { letters.value = prefs.getInt("letters", 0).takeIf { it in Letters.SIZES } ?: 0 }
        @Synchronized fun saveLetters(size: Int) {
            require(size in Letters.SIZES)
            prefs.edit().putInt("letters", size).commit()
            letters.value = size
        }

        init { Tongue.tv.value = prefs.getString("lang", null)?.takeIf { it in Tongue.ALL } ?: Tongue.FA }
        /** The TV speaks [language] from now on. */
        @Synchronized fun speak(language: String) {
            require(language in Tongue.ALL)
            prefs.edit().putString("lang", language).commit()
            Tongue.tv.value = language
            passOn()
        }

        private val telling = Executors.newSingleThreadExecutor()
        /**
         * The live TV and the VPN keep a language of their own. They are told when Kashi's is another than they were told last, and at no
         * other time: so what somebody chose in their own settings stays, and after a start all agree where the last word did not get there.
         */
        fun passOn() = telling.execute {
            try {
                val language = Tongue.tv.value
                if (language == prefs.getString("langTold", Tongue.FA)) return@execute
                box.servers.speak(language)
                if (box.live.speak(language)) prefs.edit().putString("langTold", language).apply()
            } catch (e: Exception) { Log.w("Kashi", "language", e) }
        }

        /** The VPN is to be up — kept, so it comes back by itself after a power cut. */
        var vpnWanted: Boolean
            get() = prefs.getBoolean("vpnWanted", false)
            set(v) { prefs.edit().putBoolean("vpnWanted", v).apply() }

        /** What the VPN goes back to if the server on trial comes to nothing ([Trials]); null: none is on trial. */
        var vpnBack: String?
            get() = prefs.getString("vpnBack", null)
            // set before the choice is written, and cleared after it: the power may go between the two
            set(v) { prefs.edit().putString("vpnBack", v).run { if (v != null) commit() else apply() } }

        /** The family's own word about the VPN's servers ([Own]). */
        var vpnOwn: String?
            get() = prefs.getString("vpnOwn", null)
            set(v) { prefs.edit().putString("vpnOwn", v).apply() }

        /** A new version that nobody answered about is put on at night, where Android asks nothing on the TV for it. */
        var autoUpdate: Boolean
            get() = prefs.getBoolean("autoUpdate", true)
            set(v) { prefs.edit().putBoolean("autoUpdate", v).apply() }

        /** The day a new version was last looked for. */
        var lookedForNew: Long
            get() = prefs.getLong("lookedForNew", 0)
            set(v) { prefs.edit().putLong("lookedForNew", v).apply() }

        /** Kashi's own screen was the one on the TV: after an update of Kashi it is to be there again. */
        var inFront: Boolean
            get() = prefs.getBoolean("inFront", false)
            set(v) { if (v != inFront) prefs.edit().putBoolean("inFront", v).apply() }

        // Android counts a start only when it is over, with Kashi long there; the kernel's name for it is there from its beginning
        private val boot = runCatching { File("/proc/sys/kernel/random/boot_id").readText().trim() }.getOrElse { "${Settings.Global.getInt(ctx.contentResolver, Settings.Global.BOOT_COUNT, 0)}" }
        val starts = Starts(prefs.getString("start", null), { prefs.edit().putString("start", it).apply() }, boot, SystemClock::elapsedRealtime)
        val clock = BoxClock(prefs.getString("clock", null), { prefs.edit().putString("clock", it).apply() }, boot.hashCode(), SystemClock::elapsedRealtime)
        val news = NewVersion(prefs.getLong("updateLater", 0), { prefs.edit().putLong("updateLater", it).commit() }, clock::ms, SystemClock::elapsedRealtime)
        val pairing = Pairing(prefs.getString("devices", null), { prefs.edit().putString("devices", it).apply() }, clock::ms)
        val reminders = Reminders(prefs.getString("reminders", null)) { prefs.edit().putString("reminders", it).apply() }
        private val links = QuickLinks(prefs.getString("links", null), { prefs.edit().putString("links", it).apply() }, clock::ms)
        val photos = Photos(File(ctx.filesDir, "photos"))
        val shell = ShellKeys(ctx.filesDir, ctx.applicationInfo.sourceDir, ctx.packageName)
        private val pen = Executors.newSingleThreadExecutor()
        val mail = VoiceMail(File(ctx.filesDir, "voice"), clock::ms, BuildConfig.BUILT_AT, SystemClock::elapsedRealtime, why = ::noVoice, later = { pen.execute(it) })
        private fun noVoice() = box.noVoice()
        val systemTime = SystemTime(shell)
        val filmApp = FilmApp(ctx).also { it.settle() }
        val wifi = Wifi(ctx, shell)
        val screen = Screen(ctx, shell)
        val link = Link(ctx)
        val box = AndroidBox(ctx, this)
        val cinema = Cinema(ctx, this, prefs)
        val access = Access(ctx, this, prefs)
        val api = Api(box, pairing, reminders, links)

        /** The relay's word for this box, made once: its address there is made of it. */
        private val secret = prefs.getString("secret", null) ?: ByteArray(32).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }
            .also { prefs.edit().putString("secret", it).apply() }
        val away = Away(api, secret, link::call)
        val care = CareBox(ctx, this, boot)
        val daily = DailyBox(ctx, this, prefs, boot)
        val usage = UsageBox(ctx, this, boot)
        val lock = LockBox(ctx, this, prefs, boot)
        var place: Away.Place?
            get() = prefs.getString("relay", null)?.let { Away.Place(it, prefs.getString("relayKey", "")!!) }
            set(v) { prefs.edit().putString("relay", v?.url).putString("relayKey", v?.key).apply() }

        fun saveTiles(t: List<Tile>) {
            prefs.edit().putString("tiles", Tile.listJson(t).toString()).apply()
            tiles.value = t
        }

        /** The saved home; the first time, one made of what is installed. */
        fun loadTiles() {
            val saved = prefs.getString("tiles", null)?.let { s -> runCatching { Tile.parseList(JSONArray(s)) }.getOrNull() }
            tiles.value = saved ?: Tile.firstHome(box.launchable())
            // a home from before there were films, or the live TV, gets their tile once, if it has room; taken off, it stays off
            for ((once, tile) in listOf("filmsTile" to Tile.filmsTile, "liveTile" to Tile.liveTile)) if (!prefs.getBoolean(once, false)) {
                prefs.edit().putBoolean(once, true).apply()
                val t = tiles.value
                if (saved != null && t.size < Tile.MAX && t.none { it.kind == tile.kind && it.target == tile.target }) saveTiles(t + tile.copy(color = t.size % Tile.COLORS))
            }
        }

        /** Kashi Film was given its address, or lost it. The first time it gets a tile, as the films and the live TV did; taken off, it stays off. */
        fun sawFilmApp() {
            apps.value = box.launchable()
            if (!filmApp.given || prefs.getBoolean("filmAppTile", false)) return
            prefs.edit().putBoolean("filmAppTile", true).apply()
            val t = tiles.value
            if (t.size < Tile.MAX && t.none { it.target == FilmApp.PKG }) saveTiles(t + Tile.filmAppTile.copy(color = t.size % Tile.COLORS))
        }

        /** Keeps [apps] as it is on the box: one put on or taken off shows at once, on the TV and on the phones. */
        fun followApps(ctx: Context) {
            val again = Executors.newSingleThreadExecutor()
            val look = Runnable { runCatching { apps.value = box.launchable() }.onFailure { Log.w("Kashi", "apps", it) } }
            again.execute(look)
            ctx.registerReceiver(object : BroadcastReceiver() {
                // an app that is only being replaced is back in a moment
                override fun onReceive(c: Context, i: Intent) {
                    val anew = i.getBooleanExtra(Intent.EXTRA_REPLACING, false)
                    if (i.action == Intent.ACTION_PACKAGE_REMOVED && anew) return
                    again.execute(look)
                    if (i.action == Intent.ACTION_PACKAGE_ADDED && !anew) again.execute { runCatching { lock.installed(i.data?.schemeSpecificPart.orEmpty()) }.onFailure { Log.w("Kashi", "lock", it) } }
                }
            }, IntentFilter().apply { for (a in listOf(Intent.ACTION_PACKAGE_ADDED, Intent.ACTION_PACKAGE_REMOVED, Intent.ACTION_PACKAGE_CHANGED)) addAction(a); addDataScheme("package") })
        }
    }

    fun of(ctx: Context): Parts = made ?: synchronized(this) {
        made ?: Parts(ctx.applicationContext).also { made = it; it.loadTiles(); it.followApps(ctx.applicationContext); it.passOn() }
    }

    /** IRNetFree's store is read and written on the main thread only. */
    fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        val task = FutureTask(Callable(Tongue.handed(block)))                  // a phone is answered in its own language from there too
        Handler(Looper.getMainLooper()).post(task)
        return try { task.get() } catch (e: ExecutionException) { throw e.cause ?: e }
    }
}
