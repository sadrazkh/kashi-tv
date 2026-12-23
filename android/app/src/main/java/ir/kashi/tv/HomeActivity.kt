package ir.kashi.tv

import android.content.Intent
import android.graphics.Bitmap
import android.icu.text.DateFormat
import android.icu.text.SimpleDateFormat
import android.icu.util.TimeZone
import android.icu.util.ULocale
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.VpnService
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.net.Inet4Address
import java.net.NetworkInterface
import java.time.ZoneOffset
import java.util.Date

/** The TV's home screen: what the box shows after every start, and where the Home key leads. */
class HomeActivity : ComponentActivity() {
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == RESULT_OK) Kashi.of(this).box.vpn(true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val parts = Kashi.of(this)
        ControlService.start(this)
        setContent { Home(parts) }
        askVpn(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        // the Home key while this screen shows: back to the tiles
        if (intent.hasCategory(Intent.CATEGORY_HOME)) { Kashi.slides.value = false; Kashi.of(this).pairing.close() }
        askVpn(intent)
    }

    override fun onResume() { super.onResume(); live = this }
    override fun onPause() { if (live === this) live = null; super.onPause() }

    private fun askVpn(i: Intent?) {
        if (i?.getBooleanExtra(ASK_VPN, false) != true) return
        i.removeExtra(ASK_VPN)
        val ask = VpnService.prepare(this) ?: return
        runCatching { consent.launch(ask) }          // a few boxes ship without this dialog
    }

    /** A key from a phone while this screen shows. */
    fun press(k: Key) {
        val code = when (k) {
            Key.UP -> KeyEvent.KEYCODE_DPAD_UP
            Key.DOWN -> KeyEvent.KEYCODE_DPAD_DOWN
            Key.LEFT -> KeyEvent.KEYCODE_DPAD_LEFT
            Key.RIGHT -> KeyEvent.KEYCODE_DPAD_RIGHT
            Key.OK -> KeyEvent.KEYCODE_DPAD_CENTER
            Key.BACK -> KeyEvent.KEYCODE_BACK
            else -> return
        }
        runOnUiThread {
            dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
            dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        }
    }

    companion object {
        const val ASK_VPN = "askVpn"
        /** The screen while it is the one showing. */
        @Volatile var live: HomeActivity? = null
            private set
    }
}

private val NIGHT = Color(0xFF0F2A2B)
private val CREAM = Color(0xFFFFF4DF)
private val INK = Color(0xFF15201F)
private val PLAIN = Color(0xFF21484A)
/** Glazes of Persian tilework; the ink that reads on each. */
private val GLAZE = listOf(
    Color(0xFFB8324F) to CREAM, Color(0xFF167C80) to CREAM, Color(0xFFF0B23E) to INK,
    Color(0xFF2F5FB8) to CREAM, Color(0xFF8FB65A) to INK, Color(0xFFD9693A) to INK
)
private val VAZIR = FontFamily(
    Font(com.irnetfree.vpn.R.font.vazirmatn_500, FontWeight.Medium),
    Font(com.irnetfree.vpn.R.font.vazirmatn_800, FontWeight.ExtraBold)
)
private val TV_SHAPE = RoundedCornerShape(18.dp)

/** Can be the one OK presses after a click with a mouse too, when Android takes the focus off everything that is only clickable. */
private fun Modifier.always() = focusProperties { canFocus = true }

private fun fa(s: String) = s.map { if (it in '0'..'9') '۰' + (it - '0') else it }.joinToString("")

@Composable private fun Say(text: String, size: Int, modifier: Modifier = Modifier, color: Color = CREAM, bold: Boolean = false, lines: Int = Int.MAX_VALUE, center: Boolean = false) =
    Text(text, modifier, color = color, fontSize = size.sp, maxLines = lines, overflow = TextOverflow.Ellipsis,
        style = TextStyle(fontFamily = VAZIR, fontWeight = if (bold) FontWeight.ExtraBold else FontWeight.Medium,
            lineHeight = (size * 1.5f).sp, textAlign = if (center) TextAlign.Center else TextAlign.Start))

@Composable private fun Home(parts: Kashi.Parts) {
    val tiles by Kashi.tiles.collectAsState()
    val code by parts.pairing.code.collectAsState()
    val message by Kashi.message.collectAsState()
    val slides by Kashi.slides.collectAsState()
    var trouble by remember { mutableStateOf<String?>(null) }
    val screen = LocalContext.current as ComponentActivity
    fun seen() {
        val m = Kashi.message.value ?: return
        Kashi.message.value = null
        m.reminder?.let { parts.reminders.seen(it, System.currentTimeMillis()) }
        if (m.over && !Kashi.slides.value) screen.moveTaskToBack(true)         // back to the film
    }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Box(Modifier.fillMaxSize().background(NIGHT)) {
            val m = message
            val c = code
            when {
                m != null -> MessageScreen(m, ::seen)
                c != null -> PairScreen(parts.pairing, c)
                slides -> PhotosScreen(parts.photos)
                else -> TilesScreen(parts, tiles, trouble) { t -> trouble = parts.box.open(t) }
            }
            // Back on the home screen leads nowhere, instead of out of it
            BackHandler { if (m != null) seen() else if (c != null) parts.pairing.close() else Kashi.slides.value = false }
        }
    }
}

@Composable private fun TilesScreen(parts: Kashi.Parts, tiles: List<Tile>, trouble: String?, onOpen: (Tile) -> Unit) {
    val first = remember { FocusRequester() }
    // 48 and 27 dp: the edge many TVs cut off
    Column(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 27.dp)) {
        Row(Modifier.fillMaxWidth().height(76.dp), verticalAlignment = Alignment.CenterVertically) {
            Clock()
            Spacer(Modifier.weight(1f))
            Say(trouble ?: statusLine(parts), 22, lines = 1)
        }
        Spacer(Modifier.height(14.dp))
        val all: List<Tile?> = tiles + null           // null: the phone's own tile, always last
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            all.chunked(3).forEachIndexed { r, row ->
                Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    row.forEachIndexed { i, t ->
                        val m = Modifier.weight(1f).fillMaxHeight().let { if (r == 0 && i == 0) it.focusRequester(first) else it }
                        if (t == null) TileBox("کنترل با گوشی", null, PLAIN, CREAM, m) { parts.pairing.open() }
                        else {
                            val (glaze, ink) = GLAZE[t.color]
                            val icon by produceState<Bitmap?>(null, t.target) {
                                value = if (t.kind == Tile.APP) withContext(Dispatchers.IO) { parts.box.iconBitmap(t.target) } else null
                            }
                            TileBox(t.label, icon, glaze, ink, m) { onOpen(t) }
                        }
                    }
                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
    LaunchedEffect(tiles) { runCatching { first.requestFocus() } }
}

@Composable private fun TileBox(label: String, icon: Bitmap?, glaze: Color, ink: Color, modifier: Modifier, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.05f else 1f, label = "focus")
    Column(
        modifier.always().zIndex(if (focused) 1f else 0f).scale(scale)
            .onFocusChanged { focused = it.isFocused }
            .clip(TV_SHAPE).background(glaze)
            .border(if (focused) 7.dp else 1.dp, if (focused) CREAM else Color.Transparent, TV_SHAPE)
            .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)
            .padding(22.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        if (icon != null) Image(icon.asImageBitmap(), null, Modifier.size(68.dp).clip(RoundedCornerShape(14.dp))) else Spacer(Modifier.size(1.dp))
        Say(label, 30, color = ink, bold = true, lines = 2)
    }
}

@Composable private fun Clock() {
    val now by produceState(Date()) { while (true) { value = Date(); delay(10_000) } }
    val (time, day) = remember {
        val fa = ULocale("fa_IR@calendar=persian")
        listOf(DateFormat.getPatternInstance("Hm", fa), SimpleDateFormat("EEEE d MMMM", fa)).onEach { it.timeZone = zone() }
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Say(fa(time.format(now)), 44, bold = true)
        Spacer(Modifier.width(18.dp))
        // before the build date the clock has not been set since the power came back: no day is better than a wrong one
        if (now.time >= BuildConfig.BUILT_AT) Say(fa(day.format(now)), 22)
    }
}

private fun zone(): TimeZone = Kashi.zone.let { if (it is ZoneOffset) TimeZone.getTimeZone("GMT" + it.id) else TimeZone.getTimeZone(it.id) }

/** One plain sentence about the internet; nothing when all is well. */
@Composable private fun statusLine(parts: Kashi.Parts): String {
    val step by Kashi.step.collectAsState()
    val vpn by VpnState.state.collectAsState()
    val consent by Kashi.consent.collectAsState()
    return when {
        consent -> "فیلترشکن یک اجازه می‌خواهد. با گوشی روشنش کن و اینجا تأیید کن."
        step == VpnKeeper.Step.WAIT_NETWORK -> "منتظر اینترنتم، یکی دو دقیقه صبر کن"
        step == VpnKeeper.Step.WAIT_CLOCK -> "دارم ساعت را درست می‌کنم"
        vpn == ConnState.CONNECTING -> "دارم اینترنت را آماده می‌کنم"
        parts.vpnWanted && vpn != ConnState.CONNECTED -> "اینترنت آزاد وصل نشد، دوباره امتحان می‌کنم"
        else -> ""
    }
}

@Composable private fun PairScreen(pairing: Pairing, code: String) {
    val owner by pairing.ownerNext.collectAsState()
    val address by produceState<String?>(null) { while (true) { value = homeAddress(); delay(3_000) } }
    val url = address?.let { "http://$it:${Kashi.PORT}/" }
    Row(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 40.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Say("با گوشی این را اسکن کن", 38, bold = true)
            Spacer(Modifier.height(12.dp))
            Say(if (url == null) "تلویزیون هنوز به وای‌فای یا کابل شبکه وصل نیست." else "دوربین گوشی را باز کن و روی مربع بگیر. گوشی باید به همین وای‌فای وصل باشد.", 24)
            if (url != null) {
                Spacer(Modifier.height(20.dp))
                Say("کد", 20)
                Say(fa(code.chunked(3).joinToString(" ")), 52, bold = true)
                Say("\u2066$url\u2069", 20)              // left to right, as an address is
            }
            Spacer(Modifier.height(24.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                BigButton("بستن") { pairing.close() }
                BigButton(if (owner) "مدیر می‌شود ✓" else "این گوشی مدیر باشد", first = false) { pairing.makeNextOwner() }
            }
        }
        Spacer(Modifier.width(40.dp))
        val qr = remember(url, code) { url?.let { qr("$it#$code") } }
        if (qr != null) Image(qr.asImageBitmap(), "QR", Modifier.size(340.dp).clip(TV_SHAPE).background(Color.White).padding(10.dp), filterQuality = FilterQuality.None)
    }
}

/** One photo after another; left and right go to the next and the one before, OK and Back leave. */
@Composable private fun PhotosScreen(photos: Photos) {
    val me = remember { FocusRequester() }
    var at by remember { mutableIntStateOf(0) }
    var turned by remember { mutableIntStateOf(0) }
    val photo by produceState<Bitmap?>(null, at) {
        val all = withContext(Dispatchers.IO) { photos.list() }
        if (all.isEmpty()) Kashi.slides.value = false
        else value = withContext(Dispatchers.IO) { photos.bitmap(all[Math.floorMod(at, all.size)], 1920) } ?: value
    }
    LaunchedEffect(turned) { while (true) { delay(9_000); at++ } }
    Box(Modifier.fillMaxSize().background(Color.Black).focusRequester(me).always().onPreviewKeyEvent { e ->
        val step = when (e.nativeKeyEvent.keyCode) { KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_DOWN -> 1; KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP -> -1; else -> 0 }
        if (step != 0 && e.nativeKeyEvent.action == KeyEvent.ACTION_DOWN) { at += step; turned++ }
        step != 0
    }.clickable(remember { MutableInteractionSource() }, indication = null) { Kashi.slides.value = false }) {
        photo?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
    }
    LaunchedEffect(Unit) { runCatching { me.requestFocus() } }
}

@Composable private fun MessageScreen(m: Kashi.Message, onSeen: () -> Unit) {
    if (m.reminder != null) LaunchedEffect(m) {
        val tone = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 90) }.getOrNull() ?: return@LaunchedEffect
        try { while (true) { repeat(3) { tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 400); delay(900) }; delay(180_000) } } finally { tone.release() }
    }
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Say(if (m.reminder != null) m.from else "پیام از ${m.from}", 26)
        Spacer(Modifier.height(16.dp))
        Say(m.text, if (m.text.length < 80) 52 else 34, bold = true, center = true)
        Spacer(Modifier.height(36.dp))
        BigButton("دیدم", onClick = onSeen)
    }
}

/** Light while it is the one OK presses. [first]: it is that one when the screen opens. */
@Composable private fun BigButton(label: String, first: Boolean = true, onClick: () -> Unit) {
    val me = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    Box(Modifier.focusRequester(me).always().onFocusChanged { focused = it.isFocused }.clip(TV_SHAPE).background(if (focused) CREAM else PLAIN)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)
        .padding(horizontal = 32.dp, vertical = 10.dp)) { Say(label, 28, color = if (focused) INK else CREAM, bold = true) }
    if (first) LaunchedEffect(Unit) { runCatching { me.requestFocus() } }
}

/** The address the phones reach this box at: its Wi-Fi's or cable's, never the VPN's own. */
private suspend fun homeAddress(): String? = withContext(Dispatchers.IO) {
    runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback && !it.isPointToPoint && !it.name.startsWith("tun") }
            .sortedBy { if (it.name.startsWith("eth")) 0 else if (it.name.startsWith("wlan")) 1 else 2 }
            .flatMap { it.inetAddresses.toList() }
            .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
    }.getOrNull()
}

private fun qr(text: String): Bitmap? = runCatching {
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 2))
    val px = IntArray(m.width * m.height) { i -> if (m.get(i % m.width, i / m.width)) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
    Bitmap.createBitmap(px, m.width, m.height, Bitmap.Config.RGB_565)
}.getOrNull()
