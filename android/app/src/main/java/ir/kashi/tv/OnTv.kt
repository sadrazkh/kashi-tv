package ir.kashi.tv

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Log
import android.view.KeyEvent
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Android tells what the other apps play (MediaSessionManager.getActiveSessions) only to an app that was given a service of
 * this kind, and that is all it is here for: it reads no notification. That it is given is enough, so Android may let go of it
 * as soon as it is up, and then sends it none; from Android 12 on the manifest says as well that none is wanted.
 */
class NowListener : NotificationListenerService() {
    override fun onListenerConnected() { Kashi.early(this, "NowListener"); runCatching { requestUnbind() } }

    companion object {
        /** Where Android 8.0 keeps them; later ones only write there what they hold elsewhere. */
        const val SETTING = "enabled_notification_listeners"
        fun me(ctx: Context) = ComponentName(ctx, NowListener::class.java)

        fun given(ctx: Context): Boolean = runCatching {
            if (Build.VERSION.SDK_INT >= 27) ctx.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(me(ctx))
            else Settings.Secure.getString(ctx.contentResolver, SETTING).orEmpty().contains(ctx.packageName + "/")
        }.getOrDefault(false)

        /** Up to Android 10 a box that calls itself low on memory gives this to no app at all. */
        fun can(ctx: Context): Boolean = Build.VERSION.SDK_INT > Build.VERSION_CODES.Q || !ctx.getSystemService(ActivityManager::class.java).isLowRamDevice
    }
}

/** What an app's media session tells of itself. [at]: where it was at the moment [since] (SystemClock.elapsedRealtime); below zero: it does not say. */
class Heard(val pkg: String, playback: Int, private val at: Long = 0, private val since: Long = 0, private val speed: Float = 1f, private val actions: Long = 0,
            val title: String = "", val by: String = "", val length: Long = 0) {
    /** Null: nothing is on there. */
    val state: String? = when (playback) {
        PlaybackState.STATE_PLAYING, PlaybackState.STATE_FAST_FORWARDING, PlaybackState.STATE_REWINDING -> PLAYING
        PlaybackState.STATE_PAUSED -> PAUSED
        PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING, PlaybackState.STATE_SKIPPING_TO_NEXT,
        PlaybackState.STATE_SKIPPING_TO_PREVIOUS, PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM -> LOADING
        else -> null
    }

    fun takes(action: Long): Boolean = (actions and action) != 0L

    /** A stop is always offered: see OnTv.turn. */
    val can: List<String> get() = listOfNotNull("toggle", if (takes(PlaybackState.ACTION_SEEK_TO)) "seek" else "by".takeIf { takes(PlaybackState.ACTION_FAST_FORWARD) && takes(PlaybackState.ACTION_REWIND) },
        "next".takeIf { takes(PlaybackState.ACTION_SKIP_TO_NEXT) }, "prev".takeIf { takes(PlaybackState.ACTION_SKIP_TO_PREVIOUS) })

    /** Where it is at the moment [now]: an app tells it when something changes, not as it goes. */
    fun at(now: Long): Long {
        if (at < 0) return 0
        val gone = if (state == PLAYING && since in 1..now) ((now - since) * speed.toDouble()).toLong() else 0L
        return (at + gone).coerceIn(0L, if (length > 0) length else Long.MAX_VALUE)
    }

    /** The place [ms] from here, not quite the end; null: it cannot be told, or not gone to. */
    fun by(ms: Long, now: Long): Long? =
        if (at < 0 || !takes(PlaybackState.ACTION_SEEK_TO)) null else (at(now) + ms).coerceIn(0L, if (length > 0) maxOf(0L, length - 1_000) else Long.MAX_VALUE)

    companion object {
        const val PLAYING = "playing"
        const val PAUSED = "paused"
        const val LOADING = "loading"
        /** One that rests behind another app is told for this long. After it, whoever left it there has gone on to something else. */
        const val REST_MS = 30 * 60_000L

        /**
         * The one that is "now": of the app in [front] (null: it cannot be told), else one that plays, else the last that was paused.
         * [all] come as Android ranks them, the one used last first. What is of [me], Kashi, is told in another way.
         */
        fun choose(all: List<Heard>, front: String?, me: String, now: Long): Heard? {
            val on = all.filter { it.pkg != me && it.state != null && (it.state == PLAYING || it.pkg == front || now - it.since in 0..REST_MS) }
            return best(on.filter { it.pkg == front }) ?: best(on)
        }

        private fun best(of: List<Heard>): Heard? = of.firstOrNull { it.state == PLAYING } ?: of.firstOrNull { it.state == LOADING } ?: of.maxByOrNull { it.since }
    }
}

/**
 * An answer that may take a while, for one who cannot wait: [get] gives the last one, as long as it is worth something, and
 * has the next one looked for beside it.
 */
class Kept<T>(private val clock: () -> Long, private val look: () -> T) {
    @Volatile private var last: Pair<Long, T>? = null
    private val busy = AtomicBoolean()

    fun get(): T? {
        val l = last; val now = clock()
        fun due() = last.let { it == null || now - it.first >= FRESH_MS }
        // asked once more by the one who may look: another look may have ended in between
        if (due() && busy.compareAndSet(false, true)) if (!due()) busy.set(false) else
            thread(name = "look") { try { fresh() } catch (e: Exception) { Log.w("Kashi", "look", e) } finally { busy.set(false) } }
        return if (l != null && now - l.first < OLD_MS) l.second else null
    }

    /** Waited for. */
    fun fresh(): T = look().also { last = clock() to it }

    companion object {
        const val FRESH_MS = 1_500L
        const val OLD_MS = 10_000L
    }
}

/** What is on the TV now, whichever app it is of, and the phones' buttons for it (docs/api.md). */
class OnTv(private val ctx: Context, private val parts: Kashi.Parts, private val live: LiveTv, private val name: (String) -> String) {
    /** [act]: does one of the phone's buttons, or says what is in the way. */
    private class On(val from: String, val pkg: String, val title: String, val by: String, val state: String, val at: Long, val length: Long, val can: List<String>,
                     val act: (what: String, ms: Long) -> String?)

    private val sessions = ctx.getSystemService(MediaSessionManager::class.java)
    // these two wait for another app's process, and every phone asks every few seconds
    private val liveIn = Tongue.ALL.associateWith { language -> Kept(SystemClock::elapsedRealtime) { Tongue.speaking(language) { live.now() } } }
    private val liveNow get() = liveIn.getValue(Tongue.now ?: Tongue.tv.value)
    /**
     * While an app hangs or is on its way, what is seen is nothing, the empty screen that Android draws for it, or still Kashi, which it
     * was opened over: then Android itself is asked.
     */
    private val front = Kept(SystemClock::elapsedRealtime) {
        val seen = RemoteKeys.live?.shown()?.takeIf { it != "com.android.systemui" }
        if (seen != null && seen != ctx.packageName || HomeActivity.live != null || !parts.shell.known) seen
        else parts.shell.output(Hung.FRONT, 4)?.let(Hung::front) ?: seen
    }

    /** Null: nothing. Waits for nobody but Android itself. */
    fun json(): JSONObject? = on(wait = false)?.run {
        JSONObject().put("from", from).put("pkg", pkg).put("app", name(pkg)).put("title", title).put("by", by).put("state", state).put("at", at).put("length", length).put("can", JSONArray(can))
    }

    /**
     * The app in front, for the phones to offer its page: the live TV says it of itself, playing or not. Any other is looked for
     * only while nothing plays or it is held ([quiet]), as that look is work for the app in front. Null: Kashi is, or it is not known.
     */
    fun front(quiet: Boolean): String? = when {
        HomeActivity.live != null -> null
        liveNow.get()?.optBoolean("open") == true -> LiveWay.PKG
        parts.filmApp.front() -> FilmApp.PKG
        quiet -> front.get()?.takeIf { it != ctx.packageName }
        else -> null
    }

    /**
     * The app that what the box brings in is for ([Usage]): the one that plays, else the one in front. Null: Kashi itself is, or it is not known.
     * It waits, and is asked for only while something is brought in.
     */
    fun user(): String? {
        on(wait = true)?.takeIf { it.state != Heard.PAUSED }?.let { return if (it.from == "film") null else it.pkg }
        return front(quiet = false) ?: if (HomeActivity.live != null) null else front.fresh()?.takeIf { it != ctx.packageName }
    }

    /** The app in front, waited for; null: Kashi is, or it is not known. What its windows say comes first: the two parts of Kashi have none of their own name. */
    fun there(): String? {
        if (HomeActivity.live != null) return null
        val seen = RemoteKeys.live?.shown()
        if (seen != null && seen != ctx.packageName && seen != "com.android.systemui") return seen
        if (parts.filmApp.front()) return FilmApp.PKG
        if (liveNow.fresh().optBoolean("open")) return LiveWay.PKG
        return if (seen == null) front.fresh()?.takeIf { it != ctx.packageName } else null
    }

    /** The app that can be heard, in front or not. */
    fun plays(): String? = on(wait = true)?.takeIf { it.state == Heard.PLAYING && it.from != "film" }?.pkg

    /** [pkg]: what the phone showed. A button that was pressed for one thing is not to hit another. */
    fun act(what: String, ms: Long, pkg: String): String? {
        val on = on(wait = true) ?: return tx("الان چیزی روی تلویزیون پخش نمی‌شود", "Nothing is playing on the TV right now")
        return if (on.pkg == pkg) on.act(what, ms) else tx("الان چیز دیگری روی تلویزیون است. نگاهش کن و دوباره بزن.", "Something else is on the TV now. Take a look and press again.")
    }

    /** Something is on in the app in front, playing or held for a while. */
    fun busy(): Boolean = on(wait = true) != null

    /** The channel that is on, or the video of YouTube that was opened by Kashi. */
    fun whole(): Last.On? {
        liveNow.fresh().takeIf { it.optBoolean("open") && it.optString("state") == Heard.PLAYING }?.let { o -> return o.optJSONObject("channel")?.let { Last.On(Daily.LIVE, it.optString("id"), it.optString("name")) } }
        val all = heard().map { it.first }; if (all.none { it.state == Heard.PLAYING }) return null
        val h = Heard.choose(all, if (all.size == 1) null else RemoteKeys.live?.shown(), ctx.packageName, SystemClock.elapsedRealtime())?.takeIf { it.state == Heard.PLAYING && it.title.isNotEmpty() } ?: return null
        return parts.box.youtube.seen(h.title)?.let { Last.On(Daily.VIDEO, it, h.title) }
    }

    /** The play key. False: there is nothing here that it could be for. */
    fun toggle(): Boolean { (on(wait = true) ?: return false).act("toggle", 0); return true }

    private fun on(wait: Boolean): On? = runCatching { film() ?: channel(wait) ?: other(wait) }.onFailure { Log.w("Kashi", "now", it) }.getOrNull()

    // ---- Kashi's own film

    /** Whether another one comes after it, looked for once: that is a look into its folder, on a slow flash maybe. */
    private var follows: Pair<Player.Show, Boolean>? = null

    private fun film(): On? {
        val cinema = parts.cinema; val p = cinema.player
        val s = p.show.value ?: return null; val n = p.now.value
        val next = (follows?.takeIf { it.first === s } ?: (s to (cinema.next() != null)).also { follows = it }).second
        return On("film", ctx.packageName, s.title, "", if (n.paused || n.ended || n.broken) Heard.PAUSED else if (n.waiting) Heard.LOADING else Heard.PLAYING, n.at, n.length,
            listOfNotNull("toggle".takeIf { !n.broken }, "seek".takeIf { n.length > 0 }, "next".takeIf { next })) { what, ms ->
            when (what) {
                "toggle" -> { Kashi.onMain { p.toggle() }; null }
                "next" -> cinema.next().let { if (it == null) tx("بعد از این فیلم دیگری نیست", "There is no film after this one") else it.play() }
                "prev" -> tx("قبل از این فیلم دیگری نیست", "There is no film before this one")
                else -> cinema.player(what, ms)
            }
        }
    }

    // ---- the live TV

    private fun channel(wait: Boolean): On? {
        if (HomeActivity.live != null) return null                  // it cannot be in front, whatever was said a moment ago
        val o = (if (wait) liveNow.fresh() else liveNow.get())?.takeIf { it.optBoolean("open") } ?: return null
        val c = o.optJSONObject("channel"); val state = o.optString("state")
        if (c == null && state != Heard.LOADING) return null        // its list, or another page of it
        // a channel that would not play has stopped, and the same button tries it again
        val rests = state != Heard.PLAYING && state != Heard.LOADING
        return On("live", LiveWay.PKG, c?.optString("name").orEmpty(), c?.optJSONObject("now")?.optString("title").orEmpty(), if (rests) Heard.PAUSED else state, 0, 0,
            if (c == null) emptyList() else listOf("toggle", "next", "prev")) { what, _ ->
            when (what) {
                "toggle", "next", "prev" -> live.act(what)
                "play" -> if (rests) live.act("toggle") else null
                "pause" -> if (rests) null else live.act("toggle")
                else -> tx("پخش زنده جلو و عقب نمی‌رود", "Live TV can’t be moved forward or back")
            }.also { runCatching { liveNow.fresh() } }              // the phone looks right after it
        }
    }

    // ---- the other apps

    private fun other(wait: Boolean): On? {
        val all = heard()
        // with one alone that plays it makes no difference, and what is in front is work for the very app that plays
        val shown = if (all.isEmpty() || all.singleOrNull()?.first?.state == Heard.PLAYING) null
            else if (HomeActivity.live != null) ctx.packageName else if (parts.filmApp.front()) FilmApp.PKG else if (wait) front.fresh() else front.get()
        val now = SystemClock.elapsedRealtime()
        val h = Heard.choose(all.map { it.first }, shown, ctx.packageName, now) ?: return null
        val c = all.first { it.first === h }.second
        return On("app", h.pkg, h.title, h.by, h.state ?: return null, h.at(now), h.length, h.can) { what, ms -> act(h, c, what, ms) }
    }

    /** Android may take the permission back at any moment, and an app may end while it is asked about. */
    private fun heard(): List<Pair<Heard, MediaController>> {
        if (!NowListener.given(ctx)) return emptyList()
        return runCatching { sessions.getActiveSessions(NowListener.me(ctx)) }.getOrNull().orEmpty().mapNotNull { c -> runCatching { heard(c) }.getOrNull()?.let { it to c } }
    }

    private fun heard(c: MediaController): Heard? {
        val p = c.playbackState ?: return null
        val m = c.metadata
        fun text(vararg keys: String): String = keys.firstNotNullOfOrNull { k -> m?.getText(k)?.toString()?.trim()?.ifEmpty { null } }.orEmpty().take(200)
        // Kashi Film is an app of its own to whoever looks, and to Android it is Kashi. Before its tenth version Android does not tell the session's name.
        val film = c.packageName == ctx.packageName && if (Build.VERSION.SDK_INT >= 29) c.tag.startsWith(FilmApp.SESSION) else parts.filmApp.front()
        return Heard(if (film) FilmApp.PKG else c.packageName, p.state, p.position, p.lastPositionUpdateTime, p.playbackSpeed, p.actions,
            text(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, MediaMetadata.METADATA_KEY_TITLE),
            text(MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, MediaMetadata.METADATA_KEY_ALBUM_ARTIST, MediaMetadata.METADATA_KEY_AUTHOR),
            maxOf(0L, m?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L))
    }

    private fun act(h: Heard, c: MediaController, what: String, ms: Long): String? {
        val t = c.transportControls
        when (what) {
            "toggle" -> turn(h, c, play = h.state == Heard.PAUSED)
            "play" -> if (h.state == Heard.PAUSED) turn(h, c, play = true)
            "pause" -> if (h.state != Heard.PAUSED) turn(h, c, play = false)
            "next" -> if (h.takes(PlaybackState.ACTION_SKIP_TO_NEXT)) t.skipToNext() else return NO
            "prev" -> if (h.takes(PlaybackState.ACTION_SKIP_TO_PREVIOUS)) t.skipToPrevious() else return NO
            "seek" -> if (h.takes(PlaybackState.ACTION_SEEK_TO)) t.seekTo(if (h.length > 0) ms.coerceAtMost(h.length) else ms) else return NO
            "by" -> {
                val to = h.by(ms, SystemClock.elapsedRealtime())
                if (to != null) t.seekTo(to)
                else if (ms > 0 && h.takes(PlaybackState.ACTION_FAST_FORWARD)) t.fastForward()
                else if (ms < 0 && h.takes(PlaybackState.ACTION_REWIND)) t.rewind()
                else return NO
            }
            else -> return NO
        }
        return null
    }

    /**
     * Many TV apps do not say that they can be paused, though each was made for a remote with that key. Such a one gets the key
     * first and then the word itself, as some hear only the one and some only the other: after a key that worked the word changes nothing.
     */
    private fun turn(h: Heard, c: MediaController, play: Boolean) {
        if (!h.takes(PlaybackState.ACTION_PLAY_PAUSE or (if (play) PlaybackState.ACTION_PLAY else PlaybackState.ACTION_PAUSE)))
            for (a in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) c.dispatchMediaButtonEvent(KeyEvent(a, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
        if (play) c.transportControls.play() else c.transportControls.pause()
    }

    private companion object { val NO get() = tx("این برنامه این کار را از گوشی قبول نمی‌کند", "This app doesn’t take that from a phone") }
}
