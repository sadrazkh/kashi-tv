package ir.kashi.tv

import android.view.KeyEvent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private enum class By { ASKING, PIN, TIME }

/** «قفل کودک»: why something does not open, and the two ways to a leave: a grown-up's phone, or the four digits. */
@Composable internal fun LockScreen(parts: Kashi.Parts, s: Shut) {
    var by by remember { mutableStateOf(By.ASKING) }
    // nobody is there any more: the tiles again
    LaunchedEffect(s.step, by) { delay(if (s.step == Shut.Step.ASKED) 600_000 else 180_000); parts.lock.away(s) }
    BackHandler(by != By.ASKING) { by = By.ASKING }
    Scaled {
        when (by) {
            By.PIN -> Pin(parts) { by = By.TIME }
            By.TIME -> Until(s) { parts.lock.leave(s.leave, it) }
            By.ASKING -> Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterVertically)) {
                val (title, more) = says(parts, s)
                Say(title, 44, bold = true, center = true, lines = 2)
                if (more.isNotEmpty()) Say(more, 24, center = true, lines = 2)
                val pin = @Composable { first: Boolean -> BigButton(tx("رمز دارم", "I have the PIN"), first = first, size = 24) { by = By.PIN } }
                val back = @Composable { first: Boolean -> BigButton(if (s.step == Shut.Step.LOCKED) tx("برگرد", "Back") else tx("باشه", "OK"), first = first, size = 24) { parts.lock.away(s) } }
                when (s.step) {
                    Shut.Step.LOCKED -> { BigButton(tx("از بزرگ‌تر اجازه بگیر", "Ask a grown-up")) { parts.lock.ask(s) }; pin(false); back(false) }
                    Shut.Step.ASKS -> {}
                    Shut.Step.ASKED -> { back(true); pin(false) }
                    Shut.Step.NO -> back(true)
                }
            }
        }
    }
}

private fun says(parts: Kashi.Parts, s: Shut): Pair<String, String> = when (s.step) {
    Shut.Step.ASKS -> tx("دارم می‌پرسم…", "Asking…") to ""
    Shut.Step.ASKED -> if (s.told.isNotEmpty()) tx("از ${names(s.told)} پرسیدم", "I asked ${names(s.told)}") to tx("صبر کن تا جواب بدهد. اجازه که داد، خودش باز می‌شود.", "Wait for the answer. With a yes it opens by itself.")
        else tx("خبرم به گوشی‌ای نرسید", "It reached no phone") to tx("وقتی یکی از بزرگ‌ترها کاشی را در گوشی‌اش باز کند، می‌بیند.", "A grown-up will see it on opening Kashi on the phone.")
    Shut.Step.NO -> tx("الان نه", "Not now") to tx("این بار اجازه ندادند.", "They said no this time.")
    Shut.Step.LOCKED -> Lock.said(s.why, s.label) to when (s.why) {
        Lock.Why.APP -> ""
        Lock.Why.HOURS -> parts.lock.lock.hours?.let { (from, to) -> tx("از ساعت ${hour(from)} تا ${hour(to)} باز است.", "It is open from ${hour(from)} to ${hour(to)}.") }.orEmpty()
        Lock.Why.LIMIT -> tx("فردا دوباره باز می‌شود.", "It opens again tomorrow.")
    }
}
private fun hour(m: Int) = Names.digits("%d:%02d".format(java.util.Locale.ROOT, m / 60, m % 60))

/** With the arrows, or the digits of a remote that has them. */
@Composable private fun Pin(parts: Kashi.Parts, right: () -> Unit) {
    var given by remember { mutableStateOf("") }
    var rests by remember { mutableIntStateOf(0) }
    var wrong by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { while (true) { rests = ((parts.lock.lock.waits() + 59_999) / 60_000).toInt(); delay(1_000) } }
    LaunchedEffect(given) {
        if (given.length < 4) return@LaunchedEffect
        if (withContext(Dispatchers.IO) { parts.lock.lock.opens(given) }) right() else { wrong = true; given = "" }
    }
    fun digit(d: Int) { if (given.length < 4 && rests == 0) { wrong = false; given += d } }
    fun back() { given = given.dropLast(1) }
    val look = LocalLook.current
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 20.dp).onPreviewKeyEvent { e ->
        val k = e.nativeKeyEvent; val d = when (k.keyCode) { in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> k.keyCode - KeyEvent.KEYCODE_0; in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> k.keyCode - KeyEvent.KEYCODE_NUMPAD_0; else -> -1 }
        if (d < 0 && k.keyCode != KeyEvent.KEYCODE_DEL) return@onPreviewKeyEvent false
        if (k.action == KeyEvent.ACTION_DOWN && k.repeatCount == 0) { if (d >= 0) digit(d) else back() }
        true
    }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
        Say(if (rests > 0) tx("${Names.digits(rests)} دقیقه‌ی دیگر دوباره بزن", "Try again in ${Names.digits(rests)} min") else if (wrong) tx("این رمز نبود", "That was not it") else tx("رمز چهار رقمی", "The PIN"), 34, bold = true, center = true, lines = 1)
        // numbers are written from the left in both languages
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Row(Modifier.padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                for (i in 0 until 4) Box(Modifier.size(22.dp).clip(CircleShape).background(if (i < given.length) look.header else Color.Transparent).border(3.dp, look.header, CircleShape))
            }
            for (row in listOf(1..3, 4..6, 7..9)) Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { for (d in row) Digit(Names.digits(d), first = d == 5) { digit(d) } }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { Box(Modifier.width(112.dp)); Digit(Names.digits(0)) { digit(0) }; Digit("⌫") { back() } }
        }
    }
}
@Composable private fun Digit(text: String, first: Boolean = false, press: () -> Unit) = BigButton(text, first = first, size = 28, modifier = Modifier.width(112.dp), center = true, onClick = press)

/** For how long. */
@Composable private fun Until(s: Shut, leave: (Int) -> Unit) = Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically)) {
    Say(if (s.why == Lock.Why.APP) tx("«${s.label}» تا کی باز باشد؟", "How long may “${s.label}” be open?") else tx("تا کی باز باشد؟", "How long may it be open?"), 40, bold = true, center = true, lines = 2)
    BigButton(tx("نیم ساعت", "Half an hour")) { leave(30) }
    BigButton(tx("یک ساعت", "One hour"), first = false) { leave(60) }
    BigButton(tx("تا آخر شب", "Until tonight"), first = false) { leave(Lock.NIGHT) }
}
