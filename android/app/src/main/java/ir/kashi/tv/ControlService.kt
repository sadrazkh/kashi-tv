package ir.kashi.tv

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.irnetfree.vpn.core.Store
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.concurrent.thread

/**
 * The loops here wait to the next whole 2, 3, 5 or 10 seconds of the box's own clock, so those that are due wake it together, once. Each at a moment
 * of its own they woke it more than a hundred times in half a minute, and that alone was a good part of all a resting box had to do.
 */
internal object Beat {
    /** Never more than a tenth later than [ms]; one that has only just been is not due again. */
    fun wait(now: Long, ms: Long): Long { val left = ms - now % ms; return if (left < ms / 10) left + ms else left }
}

/** Always on: the phones' web server, the relay's line, the reminders, and after a power cut the VPN (VpnKeeper) and Kashi's own screen (HomeKeeper) brought back. */
class ControlService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    @Volatile private var web: WebServer? = null
    private val quick = BootReceiver()
    /** The TV is switched off, or its picture went or came. What has to be said then goes over the internet. */
    private val ends = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
            val then = goAsync()
            thread(name = "care") { try { Kashi.of(ctx).run { if (intent.action == Intent.ACTION_SHUTDOWN) usage.last() else daily.screen(intent.action == Intent.ACTION_SCREEN_ON); care.heard(intent.action) } } catch (e: Exception) { Log.w(TAG, "care: ${e.javaClass.simpleName}") } finally { then.finish() } }
        }
    }

    private val dreams = object : BroadcastReceiver() { override fun onReceive(ctx: Context, intent: Intent) { Kashi.dreams = intent.action == Intent.ACTION_DREAMING_STARTED } }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, 41, notification(), type)
        // from Android 8 on most of what is sent to all does not get to a receiver that is only in the manifest
        ContextCompat.registerReceiver(this, quick, IntentFilter().apply { for (a in BootReceiver.QUICK) addAction(a) }, ContextCompat.RECEIVER_EXPORTED)
        ContextCompat.registerReceiver(this, ends, IntentFilter().apply { for (a in listOf(Intent.ACTION_SHUTDOWN, Intent.ACTION_SCREEN_OFF, Intent.ACTION_SCREEN_ON)) addAction(a) }, ContextCompat.RECEIVER_EXPORTED)
        ContextCompat.registerReceiver(this, dreams, IntentFilter().apply { addAction(Intent.ACTION_DREAMING_STARTED); addAction(Intent.ACTION_DREAMING_STOPPED) }, ContextCompat.RECEIVER_EXPORTED)
        // the TV's language is known only once Kashi is made, and may be changed after that
        scope.launch { Tongue.tv.collect { getSystemService(NotificationManager::class.java).notify(41, notification()) } }
        scope.launch(Dispatchers.IO) { keepHome() }
        scope.launch { serve() }
        scope.launch { keepVpn() }
        scope.launch(Dispatchers.IO) { keepSubs() }
        scope.launch(Dispatchers.IO) { keepWell() }
        scope.launch(Dispatchers.IO) { keepAway() }
        scope.launch(Dispatchers.IO) { keepKeys() }
        scope.launch(Dispatchers.IO) { keepLink() }
        scope.launch(Dispatchers.IO) { keepSite() }
        scope.launch(Dispatchers.IO) { keepNew() }
        scope.launch(Dispatchers.IO) { keepFilms() }
        scope.launch(Dispatchers.IO) { keepFetching() }
        scope.launch(Dispatchers.IO) { keepWifi() }
        scope.launch(Dispatchers.IO) { keepLiveWay() }
        scope.launch(Dispatchers.IO) { keepUsage() }
        scope.launch(Dispatchers.IO) { keepCare { look() } }
        scope.launch(Dispatchers.IO) { keepCare { reach() } }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onDestroy() {
        scope.cancel()
        unregisterReceiver(quick)
        unregisterReceiver(ends)
        unregisterReceiver(dreams)
        web?.stop()
        super.onDestroy()
    }

    private suspend fun beat(ms: Long) = delay(Beat.wait(SystemClock.elapsedRealtime(), ms))

    private suspend fun serve() {
        val parts = Kashi.of(this)
        while (web == null) {
            val w = WebServer(Kashi.PORT, parts.api, { parts.usage.sums.home(it) }, runCatching { packageManager.getPackageInfo(packageName, 0).lastUpdateTime.toString(36) }.getOrDefault("")) { name -> runCatching { assets.open("remote/$name") }.getOrNull() }
            try { w.start(30_000, false); web = w } catch (e: Exception) {
                Log.w(TAG, "port ${Kashi.PORT}: ${e.message}")
                delay(5_000)
            }
        }
    }

    /** Kashi's own screen after each start of the box, and after an update if it was there before. */
    private suspend fun keepHome() {
        val parts = Kashi.of(this)
        var last: Kashi.Start? = null
        while (true) {
            val start = Kashi.start.first { it != null && it !== last } ?: continue
            last = start
            runCatching { parts.access.started() }.onFailure { Log.w(TAG, "access", it) }      // first: the key service is one of the ways to the front
            val updated = start.by == Intent.ACTION_MY_PACKAGE_REPLACED
            if (updated && !parts.inFront) continue
            if (!updated) {
                parts.starts.told(start.by, start.at, start.quick, Process.getStartElapsedRealtime())
                if (start.by == Intent.ACTION_BOOT_COMPLETED) parts.starts.booted(start.at)
                if (HomeActivity.live != null) parts.starts.came("open")
            }
            val keeper = HomeKeeper(fresh = !updated && !start.quick && start.at < HomeKeeper.FRESH_MS)
            while (true) {
                try {
                    val now = parts.box.seen(start); val step = keeper.next(now)
                    if (!updated) parts.starts.run { covered(keeper.covered); waits(keeper.wait?.name?.lowercase(), now.front.name.lowercase()) }
                    if (step == HomeKeeper.Step.DONE) break
                    if (step == HomeKeeper.Step.COME) parts.box.toFront(once = true)?.let { Log.i(TAG, "home: $it") }
                } catch (e: Exception) { Log.w(TAG, "home", e) }
                delay(1_000)
            }
        }
    }

    private suspend fun keepVpn() {
        val parts = Kashi.of(this)
        var networkSince: Long? = null
        var lastTry = 0L
        var tries = 0
        var asked = false
        runCatching { parts.box.servers.comeBack() }.onFailure { Log.w(TAG, "vpn", it) }
        while (true) {
            try {
                val now = SystemClock.elapsedRealtime()
                val allowed = Access.vpn(this)
                Kashi.consent.value = parts.vpnWanted && !allowed
                // Android 14 saves the answer up to half an hour late, so a power cut soon after it takes it back
                if (allowed) asked = false
                else if (parts.vpnWanted && !asked && HomeActivity.live != null && Kashi.message.value == null) { asked = true; parts.box.askConsent() }
                networkSince = if (AndroidBox.hasNetwork(this)) networkSince ?: now else null
                val state = VpnState.state.value; val trying = parts.box.servers.trying
                if (state == ConnState.CONNECTED || !parts.vpnWanted || trying) tries = 0
                val step = VpnKeeper.next(VpnKeeper.Now(
                    wanted = parts.vpnWanted,
                    ready = allowed && Kashi.onMain { Store.get(this).selectionResolves() },
                    up = state == ConnState.CONNECTED || state == ConnState.CONNECTING || trying,
                    networkForMs = networkSince?.let { now - it },
                    clockOk = System.currentTimeMillis() >= BuildConfig.BUILT_AT,
                    sinceTryMs = now - lastTry,
                    tries = tries))
                Kashi.step.value = step
                if (step == VpnKeeper.Step.CONNECT) {
                    lastTry = now
                    tries++
                    parts.box.connect()?.let { Log.w(TAG, "vpn: $it") }
                }
            } catch (e: Exception) { Log.w(TAG, "vpn keeper", e) }
            beat(3_000)
        }
    }

    /** IRNetFree brings its subscriptions up to date only while its own screen is open. */
    private suspend fun keepSubs() {
        val parts = Kashi.of(this)
        while (true) {
            delay(600_000)
            try { parts.box.servers.keepFresh() } catch (e: CancellationException) { throw e } catch (e: Exception) { Log.w(TAG, "subscriptions", e) }
        }
    }

    /** With nobody there to choose another server, the box may do so itself. */
    private suspend fun keepWell() {
        val parts = Kashi.of(this)
        while (true) {
            delay(30_000)
            try { parts.box.servers.watchOver() } catch (e: CancellationException) { throw e } catch (e: Exception) { Log.w(TAG, "another server", e) }
        }
    }

    /** The line to the relay, held for as long as there is one to use. */
    private suspend fun keepAway() {
        val parts = Kashi.of(this)
        var rest = 2_000L
        while (true) {
            val place = parts.place
            if (place == null) { parts.away.up = false; beat(2_000); continue }
            try { parts.away.wait(place); rest = 2_000L } catch (e: Exception) {
                delay(rest)
                rest = minOf(rest * 2, 30_000L)
            }
        }
    }

    /** The reminders, and after a restart the ADB keys taken up again and the permissions that are gone. */
    private suspend fun keepKeys() {
        val parts = Kashi.of(this)
        var turn = 0
        while (true) {
            runCatching { parts.box.remind() }.onFailure { Log.w(TAG, "remind", it) }
            runCatching { parts.box.speak() }.onFailure { Log.w(TAG, "speak", it) }
            runCatching { parts.daily.look() }.onFailure { Log.w(TAG, "daily", it) }
            if (turn++ % 4 == 0) {
                if (!RemoteKeys.REAL_KEYS && parts.shell.known && !parts.shell.up) parts.shell.connect(setUp = false)
                runCatching { parts.access.keep() }.onFailure { Log.w(TAG, "access", it) }
            }
            beat(5_000)
        }
    }

    /** What can wait stands back at a start until Kashi's picture is there: a slow box has enough to do for that one alone. */
    private suspend fun pictureFirst() {
        if (SystemClock.elapsedRealtime() < Starts.EARLY_MS) withTimeoutOrNull(15_000) { while (HomeActivity.comes == 0) delay(250); delay(1_500) }
    }

    /** The straight line for the phones' app, for as long as this service is there. */
    private suspend fun keepLink() {
        val link = Kashi.of(this).link
        pictureFirst()
        // on Wi-Fi Android keeps what is sent to all from an app that did not ask for it, and by that a phone asks for the box's name
        runCatching { applicationContext.getSystemService(WifiManager::class.java).createMulticastLock("kashi").apply { setReferenceCounted(false); acquire() } }
        while (true) {
            runCatching { runInterruptible { link.run() } }.onFailure { if (it is CancellationException) throw it; Log.w(TAG, "link", it) }
            delay(3_000)
        }
    }

    /** How much internet the box uses. What went before the first look is in it as well. */
    private suspend fun keepUsage() {
        val parts = Kashi.of(this)
        pictureFirst()
        while (true) {
            runCatching { parts.usage.look() }.onFailure { Log.w(TAG, "usage", it) }
            beat(10_000)
        }
    }

    private suspend fun keepLiveWay() {
        while (true) {
            val state = VpnState.state.value
            runCatching { LiveWay.tell(this) }.onFailure { Log.w(TAG, "live", it) }
            withTimeoutOrNull(Beat.wait(SystemClock.elapsedRealtime(), 2_000)) { VpnState.state.first { it != state } }
        }
    }

    /** Whether a phone here can open the app's page: the QR code leads there or to this box's own. */
    private suspend fun keepSite() {
        val link = Kashi.of(this).link
        pictureFirst()
        while (true) {
            if (AndroidBox.hasNetwork(this)) link.lookForSite()
            delay(if (link.site) 1_800_000 else 30_000)
        }
    }

    /** A newer Kashi: looked for soon after the start, as the box may be on for an evening only. */
    private suspend fun keepNew() {
        val box = Kashi.of(this).box
        delay(10_000)
        while (true) {
            runCatching { box.keepNew() }.onFailure { Log.w(TAG, "new version", it) }
            beat(5_000)
        }
    }

    /** A flash that comes and goes, and the films whose time has come. */
    private suspend fun keepFilms() {
        val cinema = Kashi.of(this).cinema; val cabinet = Kashi.of(this).box.cabinet
        pictureFirst()
        while (true) {
            runCatching { cinema.look(); cabinet.look() }.onFailure { Log.w(TAG, "films", it) }
            beat(3_000)
        }
    }

    /** The films from links, on with it after a power cut too. */
    private suspend fun keepFetching() {
        val cinema = Kashi.of(this).cinema
        pictureFirst()
        while (true) {
            val rest = runCatching { cinema.work() }.onFailure { Log.w(TAG, "fetching", it) }.getOrDefault(10_000L)
            if (rest == 2_000L) beat(rest) else delay(maxOf(500L, rest))        // two seconds: there is nothing to bring
        }
    }

    /** Back onto a Wi-Fi it knows, when it is on nothing. */
    private suspend fun keepWifi() {
        val wifi = Kashi.of(this).wifi
        while (true) { beat(5_000); runCatching { wifi.keep() }.onFailure { Log.w(TAG, "wifi", it) } }
    }

    /** What happens to the box, and who is told of it. A trouble with that is told by its kind alone: its words may hold an address. */
    private suspend fun keepCare(what: CareBox.() -> Unit) {
        val care = Kashi.of(this).care
        while (true) {
            runCatching { runInterruptible { care.what() } }.onFailure { if (it is CancellationException) throw it; Log.w(TAG, "care: ${it.javaClass.simpleName}") }
            beat(5_000)
        }
    }

    private fun notification(): Notification {
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("control", tx("کنترل با گوشی", "Phone remote"), NotificationManager.IMPORTANCE_MIN))
        return NotificationCompat.Builder(this, "control")
            .setSmallIcon(R.drawable.ic_kashi).setContentTitle(tx("کنترل با گوشی روشن است", "Phone remote is on")).setOngoing(true).build()
    }

    companion object {
        private const val TAG = "Kashi"
        fun start(ctx: Context) = ContextCompat.startForegroundService(ctx, Intent(ctx, ControlService::class.java))
    }
}

/** After a start of the box, an update of Kashi and a backup brought back. As the home screen it is started anyway, and by the services that Android binds (Kashi.early); this is for where it is not. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val what = intent.action ?: return
        if (what != Intent.ACTION_BOOT_COMPLETED && what != Intent.ACTION_MY_PACKAGE_REPLACED && what !in QUICK && what != RESTORED) return
        if (what != RESTORED) Kashi.told(what)                  // KashiApp has said that one
        runCatching { ControlService.start(ctx) }.onFailure { Log.w("Kashi", what, it) }
    }

    companion object {
        /** From a box that only slept: the names some makers gave it. */
        val QUICK = setOf("android.intent.action.QUICKBOOT_POWERON", "com.htc.intent.action.QUICKBOOT_POWERON")
        /** From an alarm of our own: the box was made of a backup, and this process ended for it. */
        const val RESTORED = "ir.kashi.tv.RESTORED"
    }
}
