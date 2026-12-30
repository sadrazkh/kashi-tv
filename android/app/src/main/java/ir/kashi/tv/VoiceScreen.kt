package ir.kashi.tv

import android.graphics.Color as AndroidColor
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.ViewGroup
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player as Media
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.delay

/** A small bell first, then it plays, then it is asked whether they have seen it. ASKS: it was left alone, or not heard yet, and waits for somebody. */
private enum class Turn { BELL, PLAYS, AFTER, ASKS, BROKEN }

/** Of a message that waited, when it was sent: «امروز ساعت ۱۸:۲۰». */
internal fun sentAt(at: Long, now: Long, zone: ZoneId): String {
    val t = Instant.ofEpochMilli(at).atZone(zone)
    val hour = Names.digits("%02d:%02d".format(java.util.Locale.ROOT, t.hour, t.minute))
    val days = Instant.ofEpochMilli(now).atZone(zone).toLocalDate().toEpochDay() - t.toLocalDate().toEpochDay()
    return if (days <= 0) tx("امروز ساعت $hour", "Today at $hour") else if (days == 1L) tx("دیروز ساعت $hour", "Yesterday at $hour") else tx("${Names.digits(days)} روز پیش", "${Names.digits(days)} days ago")
}

/** A voice, or a video, over the whole TV. It begins by itself: nothing has to be found or pressed to hear it. */
@OptIn(UnstableApi::class)
@Composable internal fun VoiceScreen(parts: Kashi.Parts, m: Kashi.Message, mail: VoiceMail.Mail, onSeen: () -> Unit, onCall: () -> Unit) {
    Aloud()
    val ctx = LocalContext.current
    val look = LocalLook.current
    val view = LocalView.current
    val owner = LocalLifecycleOwner.current
    val item = remember { MediaItem.fromUri(Uri.fromFile(parts.mail.file(mail.id))) }
    val exo = remember { Player.made(ctx.applicationContext, if (mail.video) C.AUDIO_CONTENT_TYPE_MOVIE else C.AUDIO_CONTENT_TYPE_SPEECH) }
    val breaks = remember { Breaks() }
    var turn by remember { mutableStateOf(Turn.BELL) }
    var paused by remember { mutableStateOf(false) }
    var stirred by remember { mutableIntStateOf(0) }
    val me = remember { FocusRequester() }

    DisposableEffect(Unit) {
        val heard = object : Media.Listener {
            override fun onPlaybackStateChanged(state: Int) { if (state == Media.STATE_ENDED && turn == Turn.PLAYS) turn = Turn.AFTER }
            override fun onPlayerError(e: PlaybackException) {
                Log.w("Voice", mail.id, e)
                val wait = breaks.after(e.errorCode, SystemClock.elapsedRealtime())
                if (wait != null) view.postDelayed({ if (turn == Turn.PLAYS) exo.prepare() }, wait) else { turn = Turn.BROKEN; parts.mail.broken(mail.id) }
            }
        }
        // another app is on the TV now, or it was put to sleep: it is not talked to an empty room, and waits for somebody
        // (not that this screen was only just leaving, after the message before, when this one came: it is on its way back then, and nobody has heard a thing)
        var came = false
        val gone = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_RESUME) came = true
            else if (e == Lifecycle.Event.ON_STOP && came && turn != Turn.BROKEN) { exo.stop(); turn = Turn.ASKS }
        }
        exo.addListener(heard); owner.lifecycle.addObserver(gone)
        onDispose { view.keepScreenOn = false; owner.lifecycle.removeObserver(gone); exo.release() }
    }
    // one that waits for somebody lets the TV sleep: it is there again when the TV is
    LaunchedEffect(turn, paused) { view.keepScreenOn = turn == Turn.BELL || turn == Turn.PLAYS && !paused }
    LaunchedEffect(turn) {
        paused = false
        if (turn != Turn.PLAYS) exo.stop()
        if (turn == Turn.BELL) {
            while (HomeActivity.live == null) delay(100)
            bell(2)
            if (turn == Turn.BELL) turn = Turn.PLAYS
        } else if (turn == Turn.PLAYS) {
            exo.setMediaItem(item)          // a recording has no list of its own places: played again, it is opened again
            exo.playWhenReady = true
            exo.prepare()
        } else if (turn == Turn.ASKS) while (true) {
            while (HomeActivity.live == null) delay(300)
            bell(3)
            delay(180_000)
        }
    }
    // left alone at its end, or put to rest in the middle of it
    LaunchedEffect(turn, stirred, paused) { if (turn == Turn.AFTER || turn == Turn.PLAYS && paused) { delay(120_000); turn = Turn.ASKS } }
    val whole = turn == Turn.BELL || turn == Turn.PLAYS
    LaunchedEffect(whole) { if (whole) repeat(10) { withFrameNanos { }; if (runCatching { me.requestFocus() }.isSuccess) return@LaunchedEffect } }

    val at by produceState(0L, turn) { value = 0; while (turn == Turn.PLAYS) { value = exo.currentPosition; delay(250) } }
    val from = if (mail.video) tx("پیام تصویری از ${m.from}", "Video message from ${m.from}") else tx("پیام صوتی از ${m.from}", "Voice message from ${m.from}")
    Box(Modifier.fillMaxSize().onPreviewKeyEvent { e ->
        val k = e.nativeKeyEvent
        if (k.action == KeyEvent.ACTION_DOWN) stirred++
        // while it plays Back ends it, and does not say that it was seen
        if (k.keyCode != KeyEvent.KEYCODE_BACK || !whole) false else { if (k.action == KeyEvent.ACTION_UP) turn = Turn.AFTER; true }
    }) {
        if (whole) {
            if (mail.video && turn == Turn.PLAYS) AndroidView(factory = { c ->
                PlayerView(c).apply {
                    useController = false; descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS; isFocusable = false
                    setShutterBackgroundColor(AndroidColor.BLACK); setBackgroundColor(AndroidColor.BLACK); player = exo
                }
            }, modifier = Modifier.fillMaxSize(), onRelease = { it.player = null })
            // the one thing OK is for meanwhile: it rests, and goes on
            Box(Modifier.fillMaxSize().focusRequester(me).always().clickable(remember { MutableInteractionSource() }, indication = null) {
                if (turn == Turn.BELL) turn = Turn.PLAYS else { paused = !paused; exo.playWhenReady = !paused }
            })
            Scaled {
                if (mail.video && turn == Turn.PLAYS) Box(Modifier.fillMaxSize()) {
                    Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xb3000000)))).padding(start = 48.dp, end = 48.dp, top = 40.dp, bottom = 27.dp)) {
                        Say(from, 24, color = Color.White, bold = true, lines = 1)
                    }
                    if (paused) Box(Modifier.align(Alignment.Center).size(110.dp).clip(CircleShape).background(Color(0x99000000)), contentAlignment = Alignment.Center) { Drawing(Draw.PLAY, 66, Color.White) }
                } else Column(Modifier.fillMaxSize().padding(horizontal = 96.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterVertically)) {
                    Box(Modifier.size(150.dp).clip(CircleShape).background(look.surface), contentAlignment = Alignment.Center) { Drawing(if (paused) Draw.PLAY else if (mail.video) Draw.FILM else Draw.VOICE, 84, look.text) }
                    Say(from, 40, bold = true, center = true, lines = 2)
                    // how long it is only the phone knows: the recording itself does not say
                    if (!mail.video && mail.seconds > 0) CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            Say(Names.time(minOf(at, mail.seconds * 1000L)), 20)
                            Track(at / 1000f / mail.seconds, Modifier.width(420.dp).height(9.dp), look.header)
                            Say(Names.time(mail.seconds * 1000L), 20)
                        }
                    }
                }
            }
        } else Scaled {
            Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterVertically)) {
                Say(from, 40, bold = true, center = true, lines = 2)
                Say(if (turn == Turn.BROKEN) tx("این باکس نمی‌تواند پخشش کند.", "This box can’t play it.") else sentAt(mail.at, parts.clock.ms(), parts.clock.zone), 24)
                val again = if (turn == Turn.AFTER) tx("دوباره پخش کن", "Play it again") else if (mail.video) tx("ببین", "Watch") else tx("گوش کن", "Listen")
                when (turn) {
                    Turn.AFTER -> { BigButton(tx("دیدم", "Got it"), onClick = onSeen); BigButton(again, first = false, size = 24) { turn = Turn.PLAYS }; BigButton(tx("به من زنگ بزن", "Call me"), first = false, size = 24, onClick = onCall) }
                    Turn.ASKS -> BigButton(again) { turn = Turn.PLAYS }
                    else -> BigButton(tx("باشه", "OK"), onClick = onSeen)
                }
            }
        }
    }
}

/** A TV that somebody had turned down, or off, is still to be heard while a message is on it; after that it is as it was. */
@Composable internal fun Aloud() {
    val ctx = LocalContext.current
    DisposableEffect(Unit) {
        val audio = ctx.getSystemService(AudioManager::class.java); val music = AudioManager.STREAM_MUSIC
        val least = (audio.getStreamMaxVolume(music) * 2 + 4) / 5; val mute = audio.isStreamMute(music)
        val low = !audio.isVolumeFixed && (mute || audio.getStreamVolume(music) < least)
        // a TV that is off says zero: how loud it was it tells only after that
        if (low && mute) runCatching { audio.adjustStreamVolume(music, AudioManager.ADJUST_UNMUTE, 0) }
        val was = audio.getStreamVolume(music)
        if (low && was < least) runCatching { audio.setStreamVolume(music, least, 0) }
        val put = audio.getStreamVolume(music)
        // whoever has touched it meanwhile wants it as it is now
        onDispose { if (low && !audio.isStreamMute(music) && audio.getStreamVolume(music) == put) runCatching { if (was != put) audio.setStreamVolume(music, was, 0); if (mute) audio.adjustStreamVolume(music, AudioManager.ADJUST_MUTE, 0) } }
    }
}

internal suspend fun bell(times: Int) {
    val tone = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 90) }.getOrNull() ?: return delay(600)
    try { repeat(times) { tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 400); delay(900) } } finally { tone.release() }
}
