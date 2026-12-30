package ir.kashi.tv

import android.graphics.Bitmap
import android.os.SystemClock
import android.view.KeyEvent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Seconds it waits for an answer; longer before it turns the TV off under somebody's eyes. */
private const val ASKS = 20
private const val BEFORE_SLEEP = 60

/** One of them has its hour. Without an answer it begins, or where something played, goes again. */
@Composable internal fun DailyScreen(parts: Kashi.Parts, a: Asking) {
    val still = a.step == Asking.Step.STILL; val sleep = a.p.kind == Daily.SLEEP
    var left by remember { mutableIntStateOf(if (still) 120 else if (sleep) BEFORE_SLEEP else ASKS) }
    LaunchedEffect(Unit) { bell(if (still) 2 else 1) }
    LaunchedEffect(a.step) {
        when (a.step) {
            Asking.Step.ASKS -> { while (left > 0) { delay(1_000); left-- }; if (a.plays && !sleep) parts.daily.end(a, Daily.STAYED) else parts.daily.yes(a, byItself = true) }
            Asking.Step.STILL -> { while (left > 0) { delay(1_000); left-- }; parts.daily.over(a) }
            Asking.Step.OPENS -> {}
            Asking.Step.FAILED -> { delay(60_000); parts.daily.end(a, Daily.FAILED) }
        }
    }
    Scaled {
        Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 36.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterVertically)) {
            if (a.step == Asking.Step.ASKS) Say(if (a.again) tx("پیش از خاموش شدن، این بود", "Before the TV went off, this was on") else tx("ساعت ${fa(a.p.time)}", "It’s ${a.p.time}"), 26)
            Say(if (still) tx("هنوز نگاه می‌کنی؟", "Are you still watching?") else if (sleep) tx("تلویزیون را خاموش کنم؟", "Shall I turn the TV off?") else a.p.label, if (a.p.label.length < 30) 48 else 34, bold = true, center = true, lines = 2)
            when (a.step) {
                Asking.Step.ASKS -> {
                    val s = Names.digits(left)
                    if (sleep) {
                        Say(tx("اگر هنوز نگاه می‌کنی، دکمه را بزن. $s ثانیه‌ی دیگر خاموش می‌شود.", "If you’re still watching, press the button. It goes off in $s seconds."), 22, center = true)
                        BigButton(tx("نه، نگاه می‌کنم", "No, I’m watching")) { parts.daily.end(a, Daily.NO) }
                        BigButton(tx("خاموش کن", "Turn it off"), first = false, size = 24) { parts.daily.yes(a) }
                    } else {
                        Say(if (a.plays) tx("اگر نمی‌خواهی، کاری نکن. $s ثانیه‌ی دیگر می‌رود.", "If you don’t want it, do nothing. It goes away in $s seconds.") else tx("$s ثانیه‌ی دیگر خودش می‌آید.", "It comes on by itself in $s seconds."), 22, center = true)
                        BigButton(if (a.again) tx("ادامه بده", "Go on") else when (a.p.kind) { Daily.APP, Daily.LINK -> tx("باز کن", "Open it"); Daily.PHOTOS -> tx("نشان بده", "Show them"); else -> tx("پخش کن", "Play it") }) { parts.daily.yes(a) }
                        BigButton(tx("نه", "No"), first = false, size = 24) { parts.daily.end(a, Daily.NO) }
                    }
                }
                Asking.Step.STILL -> {
                    Say(tx("این خودش آمده بود و چند ساعت است کسی دکمه‌ای نزده. ${Names.digits(left)} ثانیه‌ی دیگر تمامش می‌کنم.", "This came on by itself, and nobody has pressed anything for hours. I’ll end it in ${Names.digits(left)} seconds."), 22, center = true)
                    BigButton(tx("بله، نگاه می‌کنم", "Yes, I am")) { parts.daily.end(a, Daily.PLAYED) }
                }
                Asking.Step.OPENS -> if (!sleep) Say(tx("دارم می‌آورم…", "Bringing it on…"), 26)
                Asking.Step.FAILED -> key(a.step) {
                    Say((if (sleep) tx("خاموش نشد. ", "It didn’t go off. ") else tx("نیامد. ", "It didn’t come. ")) + a.why, 24, center = true, lines = 4)
                    BigButton(tx("باشه", "OK")) { parts.daily.end(a, Daily.FAILED) }
                }
            }
        }
    }
}

/** The tiles; and once nobody has touched anything for the minutes the family chose, its photos with a large clock, until somebody does. */
@Composable internal fun Resting(parts: Kashi.Parts, tiles: @Composable () -> Unit) {
    val after by parts.daily.after.collectAsState()
    var rests by remember { mutableStateOf(false) }
    LaunchedEffect(after, rests) {
        if (rests || after == 0) return@LaunchedEffect
        val from = SystemClock.elapsedRealtime()
        while (true) {
            delay(2_000)
            if (HomeActivity.live != null && SystemClock.elapsedRealtime() - maxOf(from, HomeActivity.touched, HomeActivity.arrived) >= after * 60_000L && withContext(Dispatchers.IO) { parts.photos.list().isNotEmpty() }) { rests = true; break }
        }
    }
    if (rests && after > 0) RestScreen(parts) { rests = false } else tiles()
}

@Composable private fun RestScreen(parts: Kashi.Parts, close: () -> Unit) {
    val me = remember { FocusRequester() }
    var at by remember { mutableIntStateOf((SystemClock.elapsedRealtime() / 1_000 % 1_000).toInt()) }           // not the same one first each evening
    val photo by produceState<Bitmap?>(null, at) {
        val all = withContext(Dispatchers.IO) { parts.photos.list() }
        if (all.isEmpty()) close() else value = withContext(Dispatchers.IO) { parts.photos.bitmap(all[Math.floorMod(at, all.size)], 1920) } ?: value
    }
    LaunchedEffect(Unit) { while (true) { delay(20_000); at++ } }
    // whichever key it is, it is for this, and opens no tile: not even with its way up, which would press the first of them
    Box(Modifier.fillMaxSize().background(Color.Black).focusRequester(me).always().onPreviewKeyEvent { if (it.nativeKeyEvent.action == KeyEvent.ACTION_UP) close(); true }
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = close)) {
        photo?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
        // never long in one place: some screens keep a trace of what stands still
        Scaled {
            val (time, day) = clockWords(parts.clock)
            Box(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 27.dp), contentAlignment = if (at % 2 == 0) Alignment.BottomStart else Alignment.BottomEnd) {
                Column(horizontalAlignment = if (at % 2 == 0) Alignment.Start else Alignment.End) { OverPhoto(time, 84); if (day.isNotEmpty()) OverPhoto(day, 28) }
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { me.requestFocus() } }
}

/** To be read over any photo. */
@Composable private fun OverPhoto(text: String, size: Int) = Text(text, color = Color.White, fontSize = size.sp, maxLines = 1,
    style = TextStyle(fontFamily = VAZIR, fontWeight = FontWeight.ExtraBold, lineHeight = (size * 1.3f).sp, shadow = Shadow(Color.Black, Offset(0f, 2f), 14f)))
