package ir.kashi.tv

import android.content.Intent
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** With a phone over the box's own net, with a phone over the phone's net, or with nothing but the remote. */
private enum class Way { OWN, PHONE, REMOTE }

/**
 * The box's Wi-Fi, set at the TV. On no net at all it begins with the box's own one ([Hotspot]); beside a cable or a
 * Wi-Fi, where the phones reach the box anyway, with the nets around and a keyboard for the remote.
 */
@Composable internal fun WifiScreen(parts: Kashi.Parts) {
    val hotspot = parts.wifi.hotspot
    val screen = LocalContext.current as ComponentActivity
    val now by hotspot.now.collectAsState()
    var way by remember { mutableStateOf(if (parts.wifi.up()) Way.REMOTE else Way.OWN) }
    var trouble by remember { mutableStateOf<String?>(null) }
    val close = { hotspot.open.value = false }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (way != Way.OWN) return@rememberLauncherForActivityResult
        if (hotspot.may()) hotspot.start(false) else hotspot.fail("بی این اجازه، اندروید نمی‌گذارد وای‌فای موقت بسازم. با هات‌اسپات گوشی امتحان کن.")
    }

    // its net is there only while the TV shows it; back from the TV's settings it begins anew
    DisposableEffect(way) {
        var away = false
        val see = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_START && way != Way.REMOTE) { if (away && parts.wifi.up()) close() else hotspot.start(way == Way.PHONE) }
            else if (e == Lifecycle.Event.ON_STOP) { away = true; hotspot.stop() }
        }
        screen.lifecycle.addObserver(see)                   // it is told of ON_START now, too
        onDispose { screen.lifecycle.removeObserver(see); hotspot.stop() }
    }
    if (now.step == Hotspot.Step.PERMISSION) LaunchedEffect(now) { runCatching { ask.launch(hotspot.permissions) }.onFailure { hotspot.fail("این باکس اجازه‌اش را نپرسید. با هات‌اسپات گوشی امتحان کن.") } }
    // left alone it closes: while it is open nobody brings the box back onto a net it knows
    if (now.step in listOf(Hotspot.Step.FAILED, Hotspot.Step.LOCATION, Hotspot.Step.PERMISSION)) LaunchedEffect(now) { delay(600_000); close() }
    if (now.step == Hotspot.Step.DONE) LaunchedEffect(now) { delay(6_000); close() }

    Scaled {
        if (way == Way.REMOTE) Remote(parts, close)
        else Column(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
            val byPhone = "با هات‌اسپات گوشی" to { trouble = null; way = Way.PHONE }
            val byBox = "با وای‌فای موقت تلویزیون" to { trouble = null; way = Way.OWN }
            val byRemote = "با همین کنترل" to { trouble = null; way = Way.REMOTE }
            val byTv = "تنظیمات خود تلویزیون" to { trouble = parts.box.setup("wifi") }
            val no = "بستن" to close
            val other = if (way == Way.OWN) byPhone else byBox
            when (now.step) {
                Hotspot.Step.OFF, Hotspot.Step.LOOKING -> Told("یک لحظه…", now.said, "دارم وای‌فای‌های دور و بر را پیدا می‌کنم.", no, byRemote)
                Hotspot.Step.PERMISSION -> Told("تلویزیون یک اجازه می‌خواهد", null, "«Allow» یا «While using the app» را بزن.", no, other, byRemote)
                Hotspot.Step.LOCATION -> Told("مکان‌یابی این باکس خاموش است", trouble,
                    "بی آن، اندروید نمی‌گذارد وای‌فای موقت بسازم. «Location» را روشن کن و با دکمه‌ی برگشت بیا همین‌جا.",
                    "روشنش می‌کنم" to { trouble = runCatching { screen.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) }.exceptionOrNull()?.let { "این باکس آن صفحه را ندارد. با هات‌اسپات گوشی امتحان کن." } },
                    other, byRemote, no)
                Hotspot.Step.OWN -> Own(now, no, other, byRemote)
                Hotspot.Step.WAITING -> Asked(now, no, other, byRemote)
                Hotspot.Step.PHONE -> Opened(now, no, other, byRemote)
                Hotspot.Step.JOINING -> Told("دارم به «\u2068${now.net?.ssid}\u2069» وصل می‌شوم…", null, "تا یک دقیقه صبر کن. اگر روی تلویزیون سؤالی آمد، «Allow» را بزن.", no)
                Hotspot.Step.DONE -> Told("به «\u2068${now.net?.ssid}\u2069» وصل شد", null, "از این به بعد خودش وصل می‌شود. گوشی را هم به همین وای‌فای وصل کن.", "باشه" to close)
                Hotspot.Step.FAILED -> if (now.settings) Told("از اینجا نشد", trouble ?: now.said, "", byTv, no) else Told("از این راه نشد", trouble ?: now.said, "", other, byRemote, byTv, no)
            }
        }
    }
}

/** What to do now, and the ways on from there; the first is the one OK presses. */
@Composable private fun Told(title: String, trouble: String?, text: String, vararg ways: Pair<String, () -> Unit>) {
    Say(title, 34, bold = true)
    if (trouble != null) Say(trouble, 24, bold = true)
    if (text.isNotEmpty()) Say(text, 24)
    Ways(title, *ways)
}

@Composable private fun Ways(of: String, vararg ways: Pair<String, () -> Unit>) = key(of) {
    Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        ways.forEachIndexed { i, (label, go) -> BigButton(label, first = i == 0, size = 20, onClick = go) }
    }
}

/** Its two squares are as far apart as the TV lets them: a camera is to see one of them only. */
@Composable private fun Own(now: Hotspot.Now, vararg ways: Pair<String, () -> Unit>) {
    val net = now.net ?: return
    Say("با گوشی وای‌فای خانه را به تلویزیون بده", 28, bold = true)
    if (now.said != null) Say(now.said, 20, bold = true, lines = 2)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Square(Hotspot.qrText(net))
        Column(Modifier.width(205.dp)) {
            Say("۱. دوربین گوشی را روی این بگیر و به وای‌فای تلویزیون وصل شو.", 20, bold = true)
            Say("\u2066${net.ssid}\u2069\nرمز: \u2066${net.pass}\u2069", 16)
        }
        Column(Modifier.width(205.dp)) {
            Say("۲. بعد روی این بگیر و وای‌فای خانه را انتخاب کن.", 20, bold = true)
            Say("\u2066${now.url}\u2069\nکد: ${fa(now.code.chunked(3).joinToString(" "))}", 16)
        }
        Square("${now.url}#${now.code}")
    }
    Say("اگر گوشی گفت این وای‌فای اینترنت ندارد، بگو وصل بماند. اگر صفحه باز نشد، اینترنت سیم‌کارت را خاموش کن.", 18, lines = 2)
    Ways("own", *ways)
}

@Composable private fun Square(text: String) {
    val bits = remember(text) { qr(text) } ?: return
    Image(bits.asImageBitmap(), "QR", Modifier.size(208.dp).clip(TV_SHAPE).background(Color.White).padding(6.dp), filterQuality = FilterQuality.None)
}

/** The net a phone is to make. iPhones have no Persian menus. */
@Composable private fun Asked(now: Hotspot.Now, vararg ways: Pair<String, () -> Unit>) {
    val net = now.net ?: return
    Say("هات‌اسپات گوشی را با این اسم و رمز روشن کن", 28, bold = true)
    if (now.said != null) Say(now.said, 20, bold = true, lines = 2)
    Say("\u2066${net.ssid}\u2069      رمز: \u2066${net.pass}\u2069", 36, bold = true)
    Say("آیفون: اسمش را در \u2066Settings > General > About > Name\u2069 بگذار. بعد در \u2066Settings > Personal Hotspot\u2069 رمز را بگذار، «Maximize Compatibility» را روشن کن و همان صفحه را باز نگه دار.", 20)
    Say("اندروید: در تنظیمات هات‌اسپات، اسم و رمز را همین بگذار و باند ۲٫۴ را انتخاب کن.", 20)
    Say("تلویزیون خودش پیدایش می‌کند؛ تا یک دقیقه طول می‌کشد. اگر سؤالی آمد، «Allow» را بزن.", 20)
    Ways("asked", *ways)
}

@Composable private fun Opened(now: Hotspot.Now, vararg ways: Pair<String, () -> Unit>) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(36.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Say("به گوشی وصل شدم", 32, bold = true)
            if (now.said != null) Say(now.said, 20, bold = true, lines = 2)
            Say("با همان گوشی روی این مربع بگیر، یا این نشانی را باز کن، و وای‌فای خانه را انتخاب کن.", 22)
            Say("\u2066${now.url}\u2069\nکد: ${fa(now.code.chunked(3).joinToString(" "))}", 22, bold = true)
        }
        Square("${now.url}#${now.code}")
    }
    Ways("opened", *ways)
}

// ---- with the remote

private class Around(val ssid: String, val level: Int, val lock: Boolean, val known: Boolean)

/** The nets around, one below the other, and a keyboard for a password. */
@Composable private fun Remote(parts: Kashi.Parts, close: () -> Unit) {
    val wifi = parts.wifi
    val scope = rememberCoroutineScope()
    var round by remember { mutableIntStateOf(0) }
    /** The one to write something for; an empty name: that is to be written first. */
    var at by remember { mutableStateOf<Around?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    var said by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf<String?>(null) }
    val seen by produceState<JSONObject?>(null, round) { value = null; value = withContext(Dispatchers.IO) { runCatching { wifi.hotspot.settle(); wifi.json() }.getOrElse { JSONObject().put("can", "") } } }
    // up to Android 9 the nets are seen with the location permission alone
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { round++ }
    var asked by remember { mutableStateOf(false) }
    /** A password that was wrong is there again, to be put right. */
    var typed by remember { mutableStateOf("") }

    fun join(n: Around, pass: String) {
        busy = n.ssid; said = null; typed = pass
        scope.launch {
            val no = withContext(Dispatchers.IO) { runCatching { wifi.join(n.ssid, pass, 75) }.getOrElse { "نشد. یک بار دیگر بزن." } }
            busy = null; said = no
            if (no == null) done = n.ssid else if (n.lock) at = n
        }
    }
    LaunchedEffect(seen) { if (seen?.optString("can") == "name" && !parts.shell.known && !wifi.hotspot.sees() && !asked) { asked = true; runCatching { ask.launch(wifi.hotspot.permissions) } } }
    LaunchedEffect(at, busy, said, done) { delay(if (done != null) 6_000 else 600_000); if (busy == null) close() }
    BackHandler(at != null && busy == null) { at = null; said = null }

    val a = seen; val n = at
    Column(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
        when {
            done != null -> Told("به «\u2068$done\u2069» وصل شد", null, "از این به بعد خودش وصل می‌شود.", "باشه" to close)
            busy != null -> Told("دارم به «\u2068$busy\u2069» وصل می‌شوم…", null, "تا یک دقیقه صبر کن. اگر روی تلویزیون سؤالی آمد، «Allow» را بزن.")
            n != null -> key(n) { Keyboard(n, said, typed) { ssid, pass -> join(Around(ssid, 0, n.lock, n.known), pass) } }
            a == null -> Told("یک لحظه…", null, "دارم وای‌فای‌های دور و بر را پیدا می‌کنم.", "بستن" to close)
            a.optString("can").isEmpty() -> Told("این باکس نمی‌گذارد", said, "وای‌فایش را در تنظیمات خود تلویزیون وصل کن.", "تنظیمات خود تلویزیون" to { said = parts.box.setup("wifi") }, "بستن" to close)
            else -> {
                val nets = remember(a) { a.optJSONArray("nets")?.objects().orEmpty().map { Around(it.getString("ssid"), it.getInt("level"), it.getBoolean("lock"), it.getBoolean("known")) } }
                Say("وای‌فای خانه کدام است؟", 30, bold = true)
                said?.let { Say(it, 20, bold = true, lines = 2) }
                Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    nets.forEachIndexed { i, net -> NetButton(net, net.ssid == a.optString("ssid"), first = i == 0) { if (net.lock && !net.known) { said = null; typed = ""; at = net } else join(net, "") } }
                    BigButton("یکی دیگر، اسمش را می‌نویسم", first = nets.isEmpty(), size = 20) { said = null; typed = ""; at = Around("", 0, lock = true, known = false) }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    BigButton("دوباره بگرد", first = false, size = 20) { said = null; round++ }
                    BigButton("تنظیمات خود تلویزیون", first = false, size = 20) { said = parts.box.setup("wifi") }
                    BigButton("بستن", first = false, size = 20, onClick = close)
                }
            }
        }
    }
}

/** What OK presses while it is the light one. */
@Composable private fun Pressed(modifier: Modifier, first: Boolean, onClick: () -> Unit, content: @Composable (Color) -> Unit) {
    val look = LocalLook.current
    val me = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    Box(modifier.focusRequester(me).always().onFocusChanged { focused = it.isFocused }.clip(TV_SHAPE).background(if (focused) look.selected else look.surface)
        .border(3.dp, if (focused) look.edge else Color.Transparent, TV_SHAPE)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick), contentAlignment = Alignment.Center) { content(if (focused) look.selectedText else look.text) }
    if (first) LaunchedEffect(Unit) { runCatching { me.requestFocus() } }
}

@Composable private fun NetButton(net: Around, here: Boolean, first: Boolean, onClick: () -> Unit) = Pressed(Modifier.fillMaxWidth(), first, onClick) { ink ->
    Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            for (i in 1..4) Box(Modifier.size(6.dp, (6 * i).dp).background(if (i <= net.level) ink else ink.copy(alpha = .25f)))
        }
        Say("\u2068${net.ssid}\u2069", 24, Modifier.weight(1f), color = ink, bold = true, lines = 1)
        Say(if (here) "وصل است" else if (net.known) "رمزش را دارم" else if (net.lock) "رمز دارد" else "بی‌رمز", 18, color = ink)
    }
}

/** For the arrows and OK. All that a password may be made of is on one of its three sides. */
internal object Keys {
    const val COLUMNS = 10
    private const val DIGITS = "1234567890"
    val small = listOf(DIGITS, "qwertyuiop", "asdfghjkl@", "zxcvbnm._-")
    val large = small.map { it.uppercase() }
    val signs = listOf(DIGITS, "!#$%&*+=/?", "()[]{}<>^~", "\"'`,:;|\\@.")
}

@Composable private fun Keyboard(net: Around, said: String?, typed: String, onDone: (String, String) -> Unit) {
    var ssid by remember { mutableStateOf(net.ssid) }
    var naming by remember { mutableStateOf(net.ssid.isEmpty()) }
    var text by remember { mutableStateOf(typed) }
    var side by remember { mutableStateOf(Keys.small) }
    var trouble by remember { mutableStateOf(said) }
    fun go() {
        if (naming) { if (text.isNotBlank()) { ssid = text.trim(); text = ""; trouble = null; naming = false } }
        // a net whose name was written may be an open one
        else if (text.length in 1..7 || text.isEmpty() && net.ssid.isNotEmpty() && !net.known) trouble = "رمز وای‌فای دست‌کم ۸ حرف است"
        else onDone(ssid, text)
    }
    Say(if (naming) "اسم وای‌فای را بنویس" else "رمز «\u2068$ssid\u2069»", 28, bold = true, lines = 1)
    trouble?.let { Say(it, 20, bold = true, lines = 2) }
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Box(Modifier.fillMaxWidth().clip(TV_SHAPE).background(Color.White).padding(horizontal = 20.dp, vertical = 6.dp)) { Say("\u2066$text\u2069▏", 26, color = INK, bold = true) }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            side.forEachIndexed { y, row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    row.forEachIndexed { x, c -> Pressed(Modifier.weight(1f).height(46.dp), first = x == 0 && y == 1, { text += c }) { ink -> Say("\u2066$c\u2069", 24, color = ink, bold = true, lines = 1) } }
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                @Composable fun wide(label: String, onClick: () -> Unit) = Pressed(Modifier.weight(1f).height(46.dp), first = false, onClick) { ink -> Say(label, 20, color = ink, bold = true, lines = 1) }
                wide(if (side == Keys.large) "abc" else "ABC") { side = if (side == Keys.large) Keys.small else Keys.large }
                wide(if (side == Keys.signs) "abc" else "!#$") { side = if (side == Keys.signs) Keys.small else Keys.signs }
                wide("فاصله") { text += ' ' }
                wide("پاک کن") { text = text.dropLast(1) }
                wide(if (naming) "بعدی" else "وصل کن", ::go)
            }
        }
    }
}
