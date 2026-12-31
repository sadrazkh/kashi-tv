package ir.kashi.tv

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player.Listener
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

/** The film on the screen. Made and used on the main thread; what a phone asks about it is kept ready in [json]. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class Player(private val ctx: Context) {
    /** [id]: one of Films. [called]: its title, in each language. [file]: null for one that comes straight from the net. [type]: Catalogue.HLS where its address does not tell. [reached]: told how far it is, and whether it still plays. */
    class Show(val id: String, private val called: Words, val file: File?, val url: String, val subs: List<File>, val type: String = "", val reached: (at: Long, length: Long, on: Boolean) -> Unit) {
        val title: String get() = called.toString()
    }

    /** As it is drawn, and as the phones read it. [said]: what is wrong with it, for the one before the TV. */
    data class Now(val at: Long = 0, val length: Long = 0, val paused: Boolean = false, val waiting: Boolean = true, val ended: Boolean = false, val said: Words? = null,
                   val broken: Boolean = false, val away: Boolean = false, val subs: List<Words> = emptyList(), val sub: Int = -1, val sounds: List<Words> = emptyList(), val sound: Int = -1)

    /** Null: nothing is on. */
    val show = MutableStateFlow<Show?>(null)
    val now = MutableStateFlow(Now())
    var exo: ExoPlayer? = null
        private set
    private val main = Handler(Looper.getMainLooper())
    private var told = 0L
    private val came = Came()
    private var stuck = Stuck()

    /** All that was ever read for a film, from the net or a drive. */
    private class Came : TransferListener {
        val bytes = AtomicLong()
        override fun onTransferInitializing(source: DataSource, spec: DataSpec, isNetwork: Boolean) {}
        override fun onTransferStart(source: DataSource, spec: DataSpec, isNetwork: Boolean) {}
        override fun onBytesTransferred(source: DataSource, spec: DataSpec, isNetwork: Boolean, n: Int) { bytes.addAndGet(n.toLong()) }
        override fun onTransferEnd(source: DataSource, spec: DataSpec, isNetwork: Boolean) {}
    }

    val json: JSONObject? get() {
        val s = show.value ?: return null
        val n = now.value
        return JSONObject().put("id", s.id).put("title", s.title).put("at", n.at).put("length", n.length).put("paused", n.paused).put("waiting", n.waiting)
            .put("subs", JSONArray(n.subs.map { it.toString() })).put("sub", n.sub).put("sounds", JSONArray(n.sounds.map { it.toString() })).put("sound", n.sound)
    }

    fun open(s: Show, from: Long) {
        close()
        stuck = Stuck()
        val p = made(ctx, C.AUDIO_CONTENT_TYPE_MOVIE, came)
        exo = p
        var ran = false
        // the net goes for a moment now and then, and that is not the end of a film that ran
        val breaks = Breaks { s.file == null && ran }
        now.value = Now(at = from)
        p.addListener(object : Listener {
            override fun onPlayerError(e: PlaybackException) {
                Log.w("Player", s.title, e)
                // a server that has a fault of its own is no other than a line that is away
                val code = if ((e.cause as? HttpDataSource.InvalidResponseCodeException)?.let { it.responseCode in 500..599 } == true) PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED else e.errorCode
                val wait = breaks.after(code, SystemClock.elapsedRealtime())
                if (wait == null) now.value = now.value.copy(broken = true, waiting = false, away = false, said = why(e, s))
                // where it stood, with a decoder of its own again; what is live has gone on meanwhile
                else {
                    if (code in Breaks.AWAY) now.value = now.value.copy(away = true)
                    main.postDelayed({ if (exo === p) { if (code == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) p.seekToDefaultPosition(); p.prepare() } }, wait)
                }
            }
            override fun onPlaybackStateChanged(state: Int) { if (state == androidx.media3.common.Player.STATE_READY) { ran = true; stuck.runs(); breaks.runs(); if (now.value.away) now.value = now.value.copy(away = false) } }
            override fun onTracksChanged(t: Tracks) = tracks(t)
            override fun onEvents(player: androidx.media3.common.Player, events: androidx.media3.common.Player.Events) = tell()
        })
        val item = MediaItem.Builder().setUri(s.file?.let { Uri.fromFile(it) } ?: Uri.parse(s.url)).setSubtitleConfigurations(s.subs.map { f ->
            MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(f)).setLabel(Names.stem(f.name)).setId("own")
                .setMimeType(when (Names.ending(f.name)) { "vtt" -> MimeTypes.TEXT_VTT; "ass", "ssa" -> MimeTypes.TEXT_SSA; else -> MimeTypes.APPLICATION_SUBRIP }).build()
        })
        if (s.type == Catalogue.HLS) item.setMimeType(MimeTypes.APPLICATION_M3U8)
        p.setMediaItem(item.build(), maxOf(0, from))
        // Persian first, and one that lies beside the film was put there to be read
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setPreferredTextLanguages("fa", "per", "fas").setSelectUndeterminedTextLanguage(s.subs.isNotEmpty()).build()
        p.playWhenReady = true
        p.prepare()
        show.value = s
        told = 0
        main.postDelayed(tick, 500)
    }

    private val tick = object : Runnable {
        override fun run() {
            tell()
            val n = now.value
            exo?.let { p ->
                if (!stuck.look(n.waiting, listOf(came.bytes.get(), p.bufferedPosition, p.currentPosition), SystemClock.elapsedRealtime())) return@let
                Log.w("Player", "nothing comes any more at ${p.currentPosition}, of ${came.bytes.get()} bytes: begun anew")
                p.stop(); p.prepare()                          // where it stood, with a line and a decoder of its own again
            }
            // kept every ten seconds: after a power cut it goes on from there
            if (++told % 20 == 0L && !n.paused && !n.waiting && n.length > 0) show.value?.reached?.invoke(n.at, n.length, true)
            if (exo != null) main.postDelayed(this, 500)
        }
    }

    private fun tell() {
        val p = exo ?: return
        val state = p.playbackState
        val before = now.value
        val ended = state == androidx.media3.common.Player.STATE_ENDED
        val length = p.duration.takeIf { it != C.TIME_UNSET && !p.isCurrentMediaItemLive } ?: 0
        now.value = before.copy(at = if (ended && length > 0) length else p.currentPosition, length = length, paused = !p.playWhenReady, ended = ended,
            waiting = !before.broken && (state == androidx.media3.common.Player.STATE_BUFFERING || state == androidx.media3.common.Player.STATE_IDLE))
        if (ended && !before.ended) show.value?.reached?.invoke(maxOf(length, 1), maxOf(length, 1), true)
    }

    /** One of a kind, as they are offered: (the track, its name). */
    private fun of(type: Int): List<Pair<Tracks.Group, Int>> = exo?.currentTracks?.groups.orEmpty().filter { it.type == type }.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { g to it } }

    private fun tracks(t: Tracks) {
        fun names(type: Int, what: Words) = of(type).mapIndexed { i, (g, n) ->
            val f = g.getTrackFormat(n)
            Names.both {
                val language = f.language?.takeIf { it != C.LANGUAGE_UNDETERMINED }?.let { Locale(it).getDisplayLanguage(Locale(if (Tongue.english) Tongue.EN else Tongue.FA)) }
                listOfNotNull(language, f.label).joinToString(" · ").ifEmpty { "$what ${Names.digits(i + 1)}" }.take(60)
            }
        }
        fun chosen(type: Int) = of(type).indexOfFirst { (g, n) -> g.isTrackSelected(n) }
        val mute = t.groups.any { it.type == C.TRACK_TYPE_AUDIO } && of(C.TRACK_TYPE_AUDIO).isEmpty()
        val blind = t.groups.any { it.type == C.TRACK_TYPE_VIDEO } && of(C.TRACK_TYPE_VIDEO).isEmpty()
        now.value = now.value.copy(subs = names(C.TRACK_TYPE_TEXT, Words("زیرنویس", "Subtitles")), sub = chosen(C.TRACK_TYPE_TEXT), sounds = names(C.TRACK_TYPE_AUDIO, Words("صدا", "Sound")), sound = chosen(C.TRACK_TYPE_AUDIO),
            said = if (blind) Words("این باکس تصویر این فیلم را نمی‌شناسد.", "This box can’t show this film’s picture.") else if (mute) Words("این باکس صدای این فیلم را نمی‌شناسد.", "This box can’t play this film’s sound.") else now.value.said)
    }

    private fun choose(type: Int, n: Int) {
        val p = exo ?: return
        val b = p.trackSelectionParameters.buildUpon().clearOverridesOfType(type).setTrackTypeDisabled(type, n < 0)
        of(type).getOrNull(n)?.let { (g, i) -> b.setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)) }
        p.trackSelectionParameters = b.build()
    }
    fun sub(n: Int) = choose(C.TRACK_TYPE_TEXT, n)
    fun sound(n: Int) { if (n >= 0) choose(C.TRACK_TYPE_AUDIO, n) }

    fun pause(on: Boolean) { exo?.let { if (on) it.pause() else { if (now.value.ended) it.seekTo(0); it.play() } } }
    fun toggle() = pause(exo?.playWhenReady == true && !now.value.ended)
    fun seek(to: Long) { exo?.let { p -> p.seekTo(to.coerceIn(0, maxOf(0, (if (p.duration == C.TIME_UNSET) to else p.duration) - 1_000))); tell() } }
    fun by(ms: Long) { exo?.let { if (it.isCurrentMediaItemSeekable) seek(it.currentPosition + ms) } }

    fun close() {
        val p = exo ?: return
        main.removeCallbacks(tick)
        tell()
        val n = now.value
        if (n.length > 0 && !n.ended && !n.broken) show.value?.reached?.invoke(n.at, n.length, false)
        exo = null
        show.value = null
        p.release()
    }

    companion object {
        /** One that plays [what], a C.AUDIO_CONTENT_TYPE; other apps are still while it does. [came]: told of all that is read. */
        fun made(ctx: Context, what: Int, came: TransferListener? = null): ExoPlayer {
            // what the box cannot decode itself, where the sound decoder came with this APK
            val renderers = DefaultRenderersFactory(ctx).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).setEnableDecoderFallback(true)
            val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15_000).setReadTimeoutMs(30_000)
            return ExoPlayer.Builder(ctx, renderers).setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(ctx, http).setTransferListener(came)))
                .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(what).build(), true).build()
        }
    }

    private fun why(e: PlaybackException, s: Show): Words = when (e.errorCode) {
        in 2000..2999 -> if (s.file != null) Words("این فایل دیگر خوانده نمی‌شود. اگر روی فلش است، فلش را نگاه کن.", "This file can’t be read any more. If it is on a USB drive, check the drive.") else Words("از این سایت پخش نشد. اینترنت یا لینک را نگاه کن.", "It didn’t play from this site. Check the internet or the link.")
        in 3000..3999 -> Words("این فایل خراب است یا کاشی آن را نمی‌شناسد.", "This file is damaged, or Kashi doesn’t know its kind.")
        in 4000..5999 -> Words("این باکس این فیلم را نمی‌تواند پخش کند.", "This box can’t play this film.")
        else -> Words("پخش نشد.", "It didn’t play.")
    }
}

/**
 * Whether a film that is waited for hangs: a line that carries nothing and does not say so, or a decoder that gives no picture. Neither is
 * told as a fault, or only after half a minute. A slow line is another matter, for something comes by it. Twice as long each time, as a server
 * may need its while for the first byte; after the third time it is left to what the player itself finds out.
 */
internal class Stuck {
    private var last: Any? = null
    private var since = 0L
    private var times = 0

    /** It plays. */
    fun runs() { times = 0; last = null }

    /** Asked twice a second: is it to be begun anew? [mark]: another one as soon as anything came or moved. */
    fun look(waiting: Boolean, mark: Any, now: Long): Boolean {
        if (!waiting || mark != last) { last = if (waiting) mark else null; since = now; return false }
        if (times >= 3 || now - since < LONG shl times) return false
        times++; last = null
        return true
    }

    private companion object { const val LONG = 10_000L }
}

/**
 * Whether a film that broke off goes on by itself. The box's decoder fails now and then with nothing wrong with the film: Android
 * took it for another app, or it was started anew. Three times within a minute is no chance any more, and what this box does not
 * know at all stays so. [net]: it comes from the net and ran before: a line that is away is waited for, for a quarter of an hour.
 */
internal class Breaks(private val net: () -> Boolean = { false }) {
    private var times = 0
    private var last: Long? = null
    private var gone: Long? = null

    /** It plays: a line that goes once more has all of its time again. */
    fun runs() { gone = null }

    /** The ms to wait before it goes on, null: it is over. [code]: a PlaybackException's. */
    fun after(code: Int, now: Long): Long? {
        if (code in AWAY && net()) {
            val away = now - (gone ?: now.also { gone = it })
            return if (away < 60_000) 5_000L else if (away < 15 * 60_000) 15_000L else null
        }
        if (code !in AGAIN) return null
        if (last.let { it == null || now - it > 60_000 }) times = 0
        last = now
        return if (times < 3) 1_000L * ++times else null
    }

    companion object {
        private val AGAIN = setOf(PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW, PlaybackException.ERROR_CODE_DECODER_INIT_FAILED, PlaybackException.ERROR_CODE_DECODING_FAILED, PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED)
        val AWAY = setOf(PlaybackException.ERROR_CODE_IO_UNSPECIFIED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT)
    }
}
