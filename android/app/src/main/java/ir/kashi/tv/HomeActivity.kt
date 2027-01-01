package ir.kashi.tv

import android.Manifest
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.icu.text.DateFormat
import android.icu.text.SimpleDateFormat
import android.icu.util.TimeZone
import android.icu.util.ULocale
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.VpnState
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Date
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The TV's home screen: what the box shows after every start, and where the Home key leads. */
class HomeActivity : ComponentActivity() {
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        // the permission may be given for later, too
        Kashi.of(this).run { if (r.resultCode == RESULT_OK && vpnWanted) box.vpn(true) }
    }
    /** How often this screen came to the front: what is missing is looked for each time. */
    private val turn = mutableIntStateOf(0)
    /** The home screen is to be asked for as soon as this one has the keys. */
    private var askSoon = false
    /** Android's own question for it was refused: the next press takes the other way. */
    private var refused = false
    /** Since when something else has the keys. */
    private var away = 0L
    private val role = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        refused = r.resultCode != RESULT_OK
        // after two refusals, and on some boxes always, Android says no by itself and shows nothing
        if (refused && SystemClock.elapsedRealtime() - away < 1_000) chooseHome()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val parts = Kashi.of(this)
        ControlService.start(this)
        setContent {
            // all of it anew in another language: a sentence is read where it is said, and no screen has to watch for it
            val language by Tongue.tv.collectAsState()
            key(language) { Home(parts, turn.intValue) }
        }
        coming(intent)
        came(intent)
        askVpn(intent)
        askFiles(intent)
        askHome(intent)
    }

    /** The way this screen comes by, until it shows. The first counts: where a slow box takes long over it, the next way is tried meanwhile. */
    private var way: String? = null
    private fun coming(i: Intent) { if (way == null) way = i.getStringExtra(BY)?.takeIf { it in WAYS } ?: if (i.hasCategory(Intent.CATEGORY_HOME)) "home" else "hand" }

    /** Somebody went out: Home leads past this screen then, and only opening Kashi itself ends that. */
    private fun came(i: Intent) {
        if (!Kashi.left) return
        if (i.hasCategory(Intent.CATEGORY_HOME)) Kashi.of(this).box.leave(by = this)
        else if (i.hasCategory(Intent.CATEGORY_LAUNCHER) || i.hasCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)) Kashi.left = false
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        // the Home key while this screen shows: back to the tiles
        if (intent.hasCategory(Intent.CATEGORY_HOME)) Kashi.toTiles(Kashi.of(this))
        coming(intent)
        came(intent)
        askVpn(intent)
        askFiles(intent)
        askHome(intent)
    }

    override fun onStart() { super.onStart(); shown = true }
    override fun onUserInteraction() { super.onUserInteraction(); touched = SystemClock.elapsedRealtime() }
    override fun onResume() {
        super.onResume(); live = this; comes++; turn.intValue++; arrived = SystemClock.elapsedRealtime()
        Kashi.of(this).run {
            inFront = true
            coming(intent); starts.came(way!!); way = null
            // with another one chosen the last time, Android opens the one pressed now for this once, and has "always" for it only when it asks again
            if (choosing) { choosing = false; if (!box.isHome()) Kashi.homeTrouble.value = Words("یک قدم مانده: دوباره «بله» را بزن و این بار برای «$APP_NAME»، «Always» یا «همیشه» را انتخاب کن.", "One step left: press “Yes” again and this time choose “Always” for “$APP_NAME” (Kashi).") }
        }
    }
    override fun onPause() { if (live === this) live = null; super.onPause() }
    /** Another app is on the TV now, or the TV is off: the film waits where it is. */
    override fun onStop() {
        shown = false
        Kashi.of(this).run { cinema.player.close(); if (getSystemService(PowerManager::class.java).isInteractive) inFront = false }
        super.onStop()
    }
    override fun onWindowFocusChanged(on: Boolean) {
        super.onWindowFocusChanged(on)
        if (!on) away = SystemClock.elapsedRealtime() else if (askSoon) { askSoon = false; askHome() }
    }

    private fun askVpn(i: Intent?) {
        if (i?.getBooleanExtra(ASK_VPN, false) != true) return
        i.removeExtra(ASK_VPN)
        val ask = VpnService.prepare(this) ?: return
        runCatching { consent.launch(ask) }          // a few boxes ship without this dialog
    }

    private fun askHome(i: Intent?) {
        if (i?.getBooleanExtra(ASK_HOME, false) != true) return
        i.removeExtra(ASK_HOME)
        Kashi.left = false
        Kashi.of(this).starts.ask()
        if (hasWindowFocus()) askHome() else askSoon = true
    }

    /** One press for the home screen: Android's small question from Android 10 on, and "which home?" before it. */
    fun askHome() {
        Kashi.homeTrouble.value = null
        away = Long.MAX_VALUE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !refused) {
            val m = getSystemService(RoleManager::class.java)
            if (m != null && m.isRoleAvailable(RoleManager.ROLE_HOME) && !m.isRoleHeld(RoleManager.ROLE_HOME) && runCatching { role.launch(m.createRequestRoleIntent(RoleManager.ROLE_HOME)) }.isSuccess) return
        }
        chooseHome()
    }
    private fun chooseHome() {
        val trouble = Kashi.of(this).box.chooseHome(this)
        Kashi.homeTrouble.value = trouble
        choosing = trouble == null && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
    }

    /** Up to Android 10; later ones ask it on a page of their settings (AndroidBox). */
    private fun askFiles(i: Intent?) {
        if (i?.getBooleanExtra(ASK_FILES, false) != true) return
        i.removeExtra(ASK_FILES)
        requestPermissions(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE), 1)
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

    /** A finger on the phone's picture of this screen. */
    fun touch(x: Int, y: Int) = runOnUiThread {
        val t = SystemClock.uptimeMillis()
        for (a in intArrayOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) MotionEvent.obtain(t, t + a * 50, a, x.toFloat(), y.toFloat(), 0).let { dispatchTouchEvent(it); it.recycle() }
    }

    companion object {
        const val ASK_VPN = "askVpn"
        const val ASK_FILES = "askFiles"
        const val ASK_HOME = "askHome"
        /** By which of the [WAYS] this screen was opened, for [Starts]. */
        const val BY = "by"
        private val WAYS = setOf("keys", "over", "free", "home", "adb")
        fun intent(ctx: Context, way: String) = Intent(ctx, HomeActivity::class.java).putExtra(BY, way)
        /** The screen while it is the one showing. */
        @Volatile var live: HomeActivity? = null
            private set
        /** Android's "which home?" is on the TV. Not each screen's own: as the home screen Android makes another one of these. */
        private var choosing = false
        /** How often it came to the front. */
        @Volatile var comes = 0
            private set
        /** When a key was pressed here last, and when this screen came. */
        @Volatile var touched = 0L
            private set
        @Volatile var arrived = 0L
            private set
        /** It can be seen, also under a small window of somebody else's. */
        @Volatile var shown = false
            private set
    }
}

internal val CREAM = Color(0xFFFFF4DF)
internal val INK = Color(0xFF15201F)
/** Glazes of Persian tilework; the ink that reads on each. */
private val GLAZE = listOf(
    Color(0xFFB8324F) to CREAM, Color(0xFF167C80) to CREAM, Color(0xFFF0B23E) to INK,
    Color(0xFF2F5FB8) to CREAM, Color(0xFF8FB65A) to INK, Color(0xFFD9693A) to INK
)
internal val VAZIR = FontFamily(
    Font(com.irnetfree.vpn.R.font.vazirmatn_500, FontWeight.Medium),
    Font(com.irnetfree.vpn.R.font.vazirmatn_800, FontWeight.ExtraBold)
)
internal val TV_SHAPE = RoundedCornerShape(18.dp)

/** Can be the one OK presses after a click with a mouse too, when Android takes the focus off everything that is only clickable. */
internal fun Modifier.always() = focusProperties { canFocus = true }

/** The digits as the TV's language writes them. */
internal fun fa(s: String) = if (Tongue.english) s else s.map { if (it in '0'..'9') '۰' + (it - '0') else it }.joinToString("")  // fa

@Composable internal fun Say(text: String, size: Int, modifier: Modifier = Modifier, color: Color = LocalLook.current.header, bold: Boolean = false, lines: Int = Int.MAX_VALUE, center: Boolean = false) {
    // one with so many lines and no more gives way by itself: beside it there may be a name that never fitted
    val screen = LocalFit.current; val own = remember(screen, text, size) { if (screen != null && lines != Int.MAX_VALUE) Fit(screen.by) else null }
    val by = minOf(screen?.by ?: 1f, own?.by ?: 1f); val large = Letters.size(size, by)
    Text(text, modifier, color = color, fontSize = large.sp, maxLines = lines, overflow = TextOverflow.Ellipsis,
        onTextLayout = { if (by > 1f && (it.hasVisualOverflow || Letters.breaks(text, List(it.lineCount - 1, it::getLineEnd)))) (own ?: screen)?.tight() },
        style = TextStyle(fontFamily = VAZIR, fontWeight = if (bold) FontWeight.ExtraBold else FontWeight.Medium,
            // in English there are Persian names and messages still: each runs its own way, from the same side as the rest
            textDirection = if (Tongue.english) TextDirection.ContentOrLtr else TextDirection.Unspecified,
            lineHeight = (large * 1.5f).sp, textAlign = if (center) TextAlign.Center else if (Tongue.english) TextAlign.Left else TextAlign.Start))
}

@Composable private fun Home(parts: Kashi.Parts, turn: Int) {
    val saved by Kashi.tiles.collectAsState()
    val apps by Kashi.apps.collectAsState()
    val tiles = remember(saved, apps) { Tile.there(saved, apps) }
    val allApps by Kashi.allApps.collectAsState()
    val code by parts.pairing.code.collectAsState()
    val message by Kashi.message.collectAsState()
    val slides by Kashi.slides.collectAsState()
    val leaving by Kashi.leaving.collectAsState()
    val wifi by parts.wifi.hotspot.open.collectAsState()
    val cinema = parts.cinema
    val film by cinema.player.show.collectAsState()
    val picture by cinema.picture.collectAsState()
    val films by cinema.screen.collectAsState()
    val newer by parts.news.ask.collectAsState()
    val own by parts.box.installer.own.collectAsState()
    val going = own == Installer.Own.GOING
    var aside by remember(own) { mutableStateOf(false) }
    fun notNow() { if (going) aside = true else parts.box.updateLater() }
    val update = if (going) !aside else newer.isNotEmpty()
    // looked for again while it is asked for: it may be given on another page, or by a phone
    val wish by produceState(HomeKeeper.Wish.NOTHING, turn) { do { value = withContext(Dispatchers.IO) { parts.box.wish() }; delay(2_000) } while (value != HomeKeeper.Wish.NOTHING && !parts.starts.answered.value) }
    val answered by parts.starts.answered.collectAsState()
    val homeless = wish != HomeKeeper.Wish.NOTHING && !answered
    var trouble by remember { mutableStateOf<String?>(null) }
    val screen = LocalContext.current as HomeActivity
    val calling by Kashi.calling.collectAsState()
    val asks by Kashi.asks.collectAsState()
    val shut by Kashi.shut.collectAsState()
    fun seen() {
        val m = Kashi.message.value ?: return
        parts.box.seen(m)
        if (m.over && Kashi.message.value == null && Kashi.calling.value == null && Kashi.asks.value == null && !Kashi.slides.value) screen.moveTaskToBack(true)         // back to the film
    }
    fun callBack() { Kashi.message.value?.let { parts.box.callBack(it) } }
    fun called() {
        val c = Kashi.calling.value ?: return
        Kashi.calling.value = null
        if (c.over && Kashi.message.value == null && Kashi.asks.value == null && !Kashi.slides.value) screen.moveTaskToBack(true)
    }

    val theme by parts.theme.collectAsState()
    CompositionLocalProvider(LocalLayoutDirection provides if (Tongue.english) LayoutDirection.Ltr else LayoutDirection.Rtl, LocalLook provides looks.getValue(theme)) {
        Box(Modifier.fillMaxSize().background(LocalLook.current.base)) {
            val m = message
            val c = code
            val f = film
            // under a message it stays where it is, and goes on after it
            if (f != null) key(f) { PlayerScreen(cinema, f, covered = m != null || calling != null || asks != null || shut != null) }
            when {
                m != null -> Box(Modifier.fillMaxSize().background(LocalLook.current.base)) { if (m.mail != null && m.text.isEmpty()) key(m) { VoiceScreen(parts, m, m.mail, ::seen, ::callBack) } else key(m) { Large { MessageScreen(parts, m, ::seen, ::callBack) } } }
                calling != null -> calling?.let { c -> Box(Modifier.fillMaxSize().background(LocalLook.current.base)) { CallScreen(parts, c, ::called) } }
                asks != null -> asks?.let { a -> Box(Modifier.fillMaxSize().background(LocalLook.current.base)) { key(a.p.id) { DailyScreen(parts, a) } } }
                shut != null -> shut?.let { s -> Box(Modifier.fillMaxSize().background(LocalLook.current.base)) { key(s.id) { LockScreen(parts, s) } } }
                f != null -> {}
                wifi -> WifiScreen(parts)
                leaving -> LeaveScreen(parts.box)
                c != null -> PairScreen(parts, c)
                slides -> PhotosScreen(0, { parts.photos.list() }, { parts.photos.bitmap(it, 1920) }) { Kashi.slides.value = false }
                picture != null -> picture?.let { p ->
                    val all = remember(p) { p.parentFile?.listFiles()?.filter { Names.kind(it.name) == Names.PICTURE && !it.name.startsWith(".") }?.sortedWith(compareBy(Names.ORDER) { it.name }).orEmpty() }
                    PhotosScreen(maxOf(0, all.indexOf(p)), { all }, { Pictures.small(it, 1920) }) { cinema.picture.value = null }
                }
                films != null -> films?.let { FilmsScreen(parts, it) }
                allApps -> Large { AppsScreen(parts.box, apps.orEmpty()) { cinema.showFilms() } }
                // in the tiles' own place only: over nothing else
                homeless -> Scaled {
                    HomeQuestion(wish, { if (wish == HomeKeeper.Wish.HOME) screen.askHome() else Kashi.homeTrouble.value = parts.box.askOver(screen) }, { parts.starts.answer() })
                }
                update -> Scaled { UpdateScreen(parts, newer, going, ::notNow) }
                else -> Resting(parts) { TilesScreen(parts, tiles, trouble) { t -> trouble = parts.box.open(t) } }
            }
            // Back on the home screen leads nowhere, instead of out of it
            BackHandler { if (m != null) seen() else if (calling != null) called() else if (asks != null) asks?.let { parts.daily.end(it, Daily.NO) } else if (shut != null) shut?.let(parts.lock::away) else if (f != null) cinema.back() else if (wifi) parts.wifi.hotspot.open.value = false else if (leaving) Kashi.leaving.value = false else if (c != null) parts.pairing.close() else if (slides) Kashi.slides.value = false else if (!cinema.back()) { if (allApps) Kashi.allApps.value = false else if (homeless) parts.starts.answer() else if (update) notNow() } }
        }
    }
}

/** Grid, single row and list share one focusable control. IDs are also used by the phone. */
internal enum class ArrangementKind { GRID, ROW, LIST }

internal data class Look(
    val layout: ArrangementKind, val base: Color, val text: Color, val surface: Color,
    val selected: Color, val selectedText: Color, val header: Color = text
) {
    /** Round what has the focus. Where a theme's colour for that is hardly another than the one behind it, a light line shows where one is. */
    val edge: Color = run {
        val a = selected.luminance() + .05f; val b = base.luminance() + .05f
        if (maxOf(a, b) / minOf(a, b) < 2f) header else selected
    }
}

private val looks = mapOf(
    1 to Look(ArrangementKind.GRID, Color(0xff092f33), CREAM, Color(0xff204c4d), CREAM, INK),
    2 to Look(ArrangementKind.ROW, Color(0xff10152c), Color.White, Color(0xee22263e), CREAM, Color(0xff191b35)),
    3 to Look(ArrangementKind.LIST, Color(0xfffcf7ea), Color(0xff153f37), Color(0xfffffefa), Color(0xff155544), CREAM),
    4 to Look(ArrangementKind.LIST, Color(0xff081d31), Color.White, Color(0xe6133049), Color(0xffaaf6e5), Color(0xff082639)),
    5 to Look(ArrangementKind.ROW, Color(0xff1b1226), CREAM, Color(0xff40263e), Color(0xffffce83), Color(0xff44202e)),
    6 to Look(ArrangementKind.GRID, Color(0xfffff9e9), Color(0xff15443a), Color(0xffebf2dc), Color(0xff145944), CREAM),
    7 to Look(ArrangementKind.ROW, Color(0xffa5dced), Color(0xff153958), Color(0xfffffdf2), Color(0xffbc391c), Color.White),
    8 to Look(ArrangementKind.LIST, Color(0xff342e59), Color(0xff233154), Color(0xfffffaf9), Color(0xff353765), Color.White, Color.White),
    9 to Look(ArrangementKind.GRID, Color(0xff251c35), Color(0xfffff1d7), Color(0xff452e47), Color(0xffffbf66), Color(0xff291d33))
)
private val gardenTiles = listOf(0xffffe0d5, 0xffffe8ac, 0xffcbecda, 0xffdce7f3, 0xffffefcd, 0xffeedcea).map { Color(it) }

internal val LocalLook = compositionLocalOf { looks.getValue(Api.DEFAULT_THEME) }

/** Art is shared with the remote assets. No bitmap list or per-theme cache on low-memory boxes. */
@Composable internal fun assetBitmap(file: String, background: Boolean = false): Bitmap? {
    val assets = LocalContext.current.assets
    return key(file) {
        val bitmap by produceState<Bitmap?>(null, file) {
            value = withContext(Dispatchers.IO) {
                try {
                    assets.open("remote/$file").use { input ->
                        BitmapFactory.decodeStream(input, null, BitmapFactory.Options().apply {
                            if (background) inPreferredConfig = Bitmap.Config.RGB_565
                        })
                    }
                } catch (_: java.io.IOException) { null }
            }
        }
        bitmap
    }
}

/** Drawn for 960 x 540, whatever the TV has: the same share of it on 720p, 1080p and 4K. */
@Composable internal fun Scaled(large: Boolean = true, content: @Composable () -> Unit) = BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
    val density = LocalDensity.current
    val scale = minOf(maxWidth.value / 960f, maxHeight.value / 540f)
    CompositionLocalProvider(LocalDensity provides Density(density.density * scale, density.fontScale.coerceAtMost(1.15f))) { Box(Modifier.size(960.dp, 540.dp)) { if (large) Large(content) else content() } }
}
/** In here the letters are as large as the family chose. */
@Composable internal fun Large(content: @Composable () -> Unit) {
    val chosen by Kashi.letters.collectAsState()
    CompositionLocalProvider(LocalFit provides remember(chosen) { Fit(Letters.of(chosen)) }, content = content)
}

@Composable private fun TilesScreen(parts: Kashi.Parts, tiles: List<Tile>, trouble: String?, onOpen: (Tile) -> Unit) {
    val id by parts.theme.collectAsState()
    val look = looks.getValue(id)
    val first = remember { FocusRequester() }
    val info = trouble ?: statusLine(parts)
    val compact = id == 6 || id == 9
    // Keep the same 16:9 art and safe margins in 720p, 1080p and 4K.
    BoxWithConstraints(Modifier.fillMaxSize().background(look.base), contentAlignment = Alignment.Center) {
        val scale = minOf(maxWidth.value / 960f, maxHeight.value / 540f)
        val density = LocalDensity.current
        // in here and a frame later: what is inside BoxWithConstraints is made after the effects outside it have run
        LaunchedEffect(tiles, id) { repeat(10) { withFrameNanos { }; if (runCatching { first.requestFocus() }.isSuccess) return@LaunchedEffect } }
        CompositionLocalProvider(LocalDensity provides Density(density.density * scale, density.fontScale.coerceAtMost(1.15f))) {
            Box(Modifier.size(960.dp, 540.dp)) { Large {
                if (id != 1) assetBitmap("theme-$id.webp", true)?.let {
                    Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.FillBounds)
                }
                // the drawings leave the right half free, whichever way is written
                Row(Modifier.align(AbsoluteAlignment.TopRight).padding(start = 48.dp, top = 27.dp, end = 48.dp)
                    .width(if (compact) 414.dp else 864.dp).height(if (id == 2 || id == 4 || id == 5) 98.dp else 64.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    if (info.isNotEmpty()) {
                        Box(Modifier.fillMaxWidth().clip(TV_SHAPE).background(Color(0xee162135)).padding(9.dp)) {
                            Say(info, 19, Modifier.fillMaxWidth(), color = CREAM, center = true, lines = 2)
                        }
                    } else {
                        if (id == 2 || compact) Clock(parts.clock, look.header, id)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Image(painterResource(R.drawable.ic_kashi), null, Modifier.size(if (compact) 34.dp else 43.dp))
                            Say(tx("کاشی", "Kashi"), if (compact) 25 else 29, color = look.header, bold = true)
                        }
                        if (id != 2 && !compact) Clock(parts.clock, look.header, id)
                    }
                }
                val isRow = look.layout == ArrangementKind.ROW
                val isList = look.layout == ArrangementKind.LIST
                val panelWidth = when {
                    compact || id == 3 -> 414
                    id == 4 -> 364
                    id == 8 -> 390
                    else -> 864
                }
                val panel = Modifier.align(if (isRow) Alignment.BottomCenter else AbsoluteAlignment.TopRight)
                    .absolutePadding(right = if (isRow) 0.dp else 48.dp, top = if (isRow) 0.dp else 108.dp, bottom = 36.dp)
                    .size(panelWidth.dp, (if (isRow) 147 else 396).dp)
                val gap = if (id == 8) 7.dp else 13.dp
                // the phone's and the one with every app: beside the tiles in a row, else a low row of their own under them
                val rows = if (isRow) listOf(tiles + OWN) else tiles.chunked(if (isList) 1 else 2) + listOf(OWN)
                val glass = if (id == 8) Modifier.clip(RoundedCornerShape(30.dp)).background(Color(0xece8e6f4)).padding(15.dp) else Modifier
                Column(panel.then(glass), verticalArrangement = Arrangement.spacedBy(gap, Alignment.CenterVertically)) {
                    rows.forEachIndexed { y, row ->
                        val own = !isRow && y == rows.lastIndex
                        val height = when {
                            isList -> Modifier.height(if (rows.size > 5) 54.dp else 66.dp)
                            own -> Modifier.height(58.dp)
                            else -> Modifier.weight(1f)
                        }
                        Row(Modifier.fillMaxWidth().then(height), horizontalArrangement = Arrangement.spacedBy(13.dp, Alignment.CenterHorizontally)) {
                            row.forEachIndexed { x, tile ->
                                val m = Modifier.weight(1f).fillMaxHeight()
                                    .then(if (x == 0 && y == 0) Modifier.focusRequester(first) else Modifier)
                                HomeButton(parts.box, tile, id, look, own, tiles.size + 1, m) {
                                    when (tile) { PHONE -> parts.pairing.open(); APPS -> Kashi.allApps.value = true; else -> onOpen(tile) }
                                }
                            }
                        }
                    }
                }
                VersionLabel(Modifier.align(Alignment.BottomEnd).padding(end = 48.dp, bottom = 8.dp))
            } }
        }
    }
}

/** Kashi's own two buttons, after the tiles on every home. */
private val PHONE = Tile("phone", "", "", 0)
private val APPS = Tile("apps", "", "", 0)
private val OWN = listOf(PHONE, APPS)
private fun Tile.said() = when (this) { PHONE -> tx("کنترل با گوشی", "Phone remote"); APPS -> tx("همه‌ی برنامه‌ها", "All apps"); else -> shown }

@Composable private fun HomeButton(box: AndroidBox, tile: Tile, id: Int, look: Look, own: Boolean,
                                   count: Int, modifier: Modifier, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.025f else 1f, label = "focus")
    val circle = id == 5
    val horizontal = own || look.layout == ArrangementKind.LIST
    val glaze = if (id == 1 && tile !in OWN) GLAZE[tile.color] else null
    val bg = when {
        glaze != null -> glaze.first
        focused -> look.selected
        id == 6 && tile !in OWN -> gardenTiles[tile.color]
        else -> look.surface
    }
    val fg = glaze?.second ?: if (focused) look.selectedText else look.text
    val line = when {
        !focused -> look.text.copy(alpha = .14f)
        id == 7 || id == 1 -> CREAM
        else -> look.selected
    }
    val label = tile.said()
    val shape = RoundedCornerShape(if (horizontal) 16.dp else 21.dp)
    val outer = modifier.always().zIndex(if (focused) 1f else 0f).scale(scale)
        .onFocusChanged { focused = it.isFocused }
        .clip(shape).clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)
    val surface = if (circle) outer else outer.background(bg).border(if (focused) 4.dp else 1.dp, line, shape)
    val dense = count == 6
    // what the drawings are put on: they are as colourful as on the phones where that can be seen, else in the text's colour
    val ink = if (focused || glaze != null) Ink(fg, bg) else Ink(null, bg, dim = bg.luminance() > .4f)
    if (horizontal) {
        Row(surface.padding(horizontal = if (own) 9.dp else 15.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(if (own) 9.dp else 14.dp, if (own) Alignment.CenterHorizontally else Alignment.Start)) {
            HomeIcon(box, tile, if (own) 27 else if (dense) 32 else 39, ink)
            Say(label, if (own) 18 else if (dense || label.length > 19) 20 else 24, Modifier.weight(1f, fill = false), fg, true, 1)
        }
    } else {
        val strip = look.layout == ArrangementKind.ROW
        val size = if (strip && dense) 18 else if (strip || dense) 20 else if (id == 1) 28 else 21
        Box(surface, contentAlignment = Alignment.Center) {
            if (glaze != null) assetBitmap("motif.png")?.let {
                Image(it.asImageBitmap(), null, Modifier.align(Alignment.BottomEnd).fillMaxHeight(), alpha = .18f)
            }
            Column(Modifier.padding(horizontal = if (id == 1) 17.dp else 6.dp).fillMaxWidth(),
                horizontalAlignment = if (id == 1) Alignment.Start else Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically)) {
                if (circle) {
                    Box(Modifier.size(76.dp).clip(CircleShape).background(bg)
                        .border(if (focused) 5.dp else 1.dp, line, CircleShape), contentAlignment = Alignment.Center) {
                        HomeIcon(box, tile, 43, ink)
                    }
                    // a strip is as low as it was drawn: two lines of larger letters leave less for what is above them
                } else HomeIcon(box, tile, if (dense || strip && (LocalFit.current?.by ?: 1f) > 1f) 40 else 52, ink)
                Say(label, size, color = if (circle) (if (focused) look.selected else look.text) else fg,
                    bold = true, lines = 2, center = id != 1)
            }
        }
    }
}

/** How a drawing stands out from what it is on: in [text]'s colour, or in its own, darker with [dim] on a light ground. */
private class Ink(val text: Color?, val ground: Color, val dim: Boolean = false) {
    fun on(symbol: Int): ColorFilter? = when {
        text != null && symbol == 0 -> ColorFilter.colorMatrix(ColorMatrix(floatArrayOf(        // a white arrow on red: the red as the text, the arrow as the ground
            0f, ground.red - text.red, 0f, 0f, text.red * 255,
            0f, ground.green - text.green, 0f, 0f, text.green * 255,
            0f, ground.blue - text.blue, 0f, 0f, text.blue * 255,
            0f, 0f, 0f, 1f, 0f)))
        text != null -> ColorFilter.tint(text)
        dim -> ColorFilter.colorMatrix(ColorMatrix().apply { setToScale(.62f, .62f, .62f, 1f) })
        else -> null
    }
}

/** The same drawing or icon as on the phones (drawTiles() in app.js). */
@Composable private fun HomeIcon(box: AndroidBox, tile: Tile, size: Int, ink: Ink) {
    val symbol = when (tile) { PHONE -> 4; APPS -> 6; else -> tile.symbol }
    val app by produceState<Bitmap?>(null, tile) {
        value = if (tile.kind == Tile.APP && symbol == 6) withContext(Dispatchers.IO) { box.iconBitmap(tile.target) } else null
    }
    val loaded = app
    val icon = loaded ?: assetBitmap("symbol-$symbol.png")
    Box(Modifier.size(size.dp), contentAlignment = Alignment.Center) {
        icon?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize().clip(RoundedCornerShape(7.dp)),
            colorFilter = if (loaded == null) ink.on(symbol) else null) }
    }
}

/** Every app of the box, in the order the phones list them in. */
@Composable private fun AppsScreen(box: AndroidBox, apps: List<Pair<String, String>>, films: () -> String?) {
    val first = remember { FocusRequester() }
    var trouble by remember { mutableStateOf<String?>(null) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val columns = ((maxWidth.value - 96) / 140).toInt().coerceIn(3, 8)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 48.dp, vertical = 27.dp), verticalArrangement = Arrangement.spacedBy(13.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Say(trouble ?: APPS.said(), 30, Modifier.weight(1f), bold = true)
                BigButton(tx("فیلم‌ها و فایل‌ها", "Films and files"), first = false, size = 20) { trouble = films() }
            }
            apps.chunked(columns).forEachIndexed { y, row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                    row.forEachIndexed { x, (pkg, label) ->
                        key(pkg) { AppButton(box, pkg, Tile.appName(pkg, label), Modifier.weight(1f).then(if (x == 0 && y == 0) Modifier.focusRequester(first) else Modifier)) { trouble = box.openApp(pkg) } }
                    }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
        LaunchedEffect(apps.isEmpty()) { repeat(10) { withFrameNanos { }; if (runCatching { first.requestFocus() }.isSuccess) return@LaunchedEffect } }
    }
}

@Composable private fun AppButton(box: AndroidBox, pkg: String, label: String, modifier: Modifier, onClick: () -> Unit) {
    val look = LocalLook.current
    var focused by remember { mutableStateOf(false) }
    val icon by produceState<Bitmap?>(null, pkg) { value = withContext(Dispatchers.IO) { box.iconBitmap(pkg) } }
    Column(modifier.height(126.dp).always().onFocusChanged { focused = it.isFocused }.clip(TV_SHAPE).background(if (focused) look.selected else look.surface)
        .border(3.dp, if (focused) look.edge else Color.Transparent, TV_SHAPE)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick).padding(horizontal = 7.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterVertically)) {
        Box(Modifier.size(54.dp)) { icon?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize().clip(RoundedCornerShape(9.dp))) } }
        Say(label, 16, color = if (focused) look.selectedText else look.text, bold = true, lines = 2, center = true)
    }
}

/** The time and the day in the TV's words; no day while the clock cannot be right. */
@Composable internal fun clockWords(clock: BoxClock): Pair<String, String> {
    // the minute and the zone: one set from a phone shows at once, and nothing is drawn anew in between
    val at by produceState(clock.ms() / 60_000 to clock.zone) { while (true) { delay(1_000); value = clock.ms() / 60_000 to clock.zone } }
    val (time, day) = remember(at.second) {
        val here = ULocale(if (Tongue.english) "en_GB" else "fa_IR@calendar=persian")
        listOf(DateFormat.getPatternInstance("Hm", here), SimpleDateFormat("EEEE d MMMM", here)).onEach { it.timeZone = icu(at.second) }
    }
    val now = Date(at.first * 60_000)
    return fa(time.format(now)) to if (now.time >= BuildConfig.BUILT_AT) fa(day.format(now)) else ""
}

@Composable private fun Clock(clock: BoxClock, color: Color, id: Int) {
    val (time, dayText) = clockWords(clock)
    if (id == 2 || id == 4 || id == 5) {
        Column(horizontalAlignment = if (id == 2) Alignment.Start else Alignment.End) {
            Say(time, 41, color = color, bold = true)
            if (dayText.isNotEmpty()) Say(dayText, 19, color = color, lines = 1)
        }
    } else {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Say(time, 34, color = color, bold = true)
            if (dayText.isNotEmpty()) Say(dayText, 18, color = color, lines = 1)
        }
    }
}

private fun icu(zone: ZoneId): TimeZone = TimeZone.getTimeZone(if (zone is ZoneOffset) "GMT" + zone.id else zone.id)

/** One plain sentence about the internet; nothing when all is well. */
@Composable private fun statusLine(parts: Kashi.Parts): String {
    val step by Kashi.step.collectAsState()
    val vpn by VpnState.state.collectAsState()
    val consent by Kashi.consent.collectAsState()
    return when {
        consent -> tx("فیلترشکن یک اجازه می‌خواهد. با گوشی روشنش کن و اینجا تأیید کن.", "The VPN needs a permission. Turn it on with the phone and confirm here.")
        step == VpnKeeper.Step.WAIT_NETWORK -> tx("منتظر اینترنتم، یکی دو دقیقه صبر کن", "Waiting for the internet, give it a minute or two")
        step == VpnKeeper.Step.WAIT_CLOCK -> tx("دارم ساعت را درست می‌کنم", "Setting the clock")
        vpn == ConnState.CONNECTING -> tx("دارم اینترنت را آماده می‌کنم", "Getting the internet ready")
        parts.vpnWanted && vpn != ConnState.CONNECTED -> tx("اینترنت آزاد وصل نشد، دوباره امتحان می‌کنم", "The VPN did not connect, trying again")
        else -> ""
    }
}

@Composable private fun PairScreen(parts: Kashi.Parts, code: String) {
    val pairing = parts.pairing
    // null: not looked yet; empty: the box has none
    val address by produceState<String?>(null) { while (true) { value = withContext(Dispatchers.IO) { Link.homeAddress() ?: "" }; delay(3_000) } }
    val alone = address == ""
    val url = address?.takeIf { it.isNotEmpty() }?.let { "http://$it:${Kashi.PORT}/" }
    // the app, which opens on any network from then on; the box's own page where this home's internet does not reach it
    val here by produceState<String?>(null) { while (true) { value = withContext(Dispatchers.IO) { if (parts.link.site) parts.link.here() else null }; delay(1_000) } }
    Row(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 40.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Say(if (alone) tx("تلویزیون به شبکه وصل نیست", "The TV is not on a network") else tx("با گوشی این را اسکن کن", "Scan this with a phone"), 38, bold = true)
            Spacer(Modifier.height(12.dp))
            Say(if (alone) tx("کابل را وصل کن یا وای‌فای را تنظیم کن.", "Plug in the cable or set up Wi-Fi.") else tx("دوربین گوشی را باز کن و روی مربع بگیر. گوشی باید به همین وای‌فای وصل باشد.", "Open the phone’s camera and point it at the square. The phone must be on this same Wi-Fi."), 24)
            if (url != null) {
                Spacer(Modifier.height(20.dp))
                Say(tx("کد", "Code"), 20)
                Say(fa(code.chunked(3).joinToString(" ")), 52, bold = true)
                Say("\u2066$url\u2069", 20)              // left to right, as an address is
            }
            Spacer(Modifier.height(24.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                BigButton(tx("بستن", "Close"), first = !alone) { pairing.close() }
                BigButton(tx("تنظیم وای‌فای", "Set up Wi-Fi"), first = alone) { parts.wifi.hotspot.open.value = true }
            }
        }
        Spacer(Modifier.width(40.dp))
        val qr = remember(url, code, here) { url?.let { qr(if (here != null) "${Link.SITE}#$code-$here" else "$it#$code") } }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            if (qr != null) {
                Image(qr.asImageBitmap(), "QR", Modifier.size(340.dp).clip(TV_SHAPE).background(Color.White).padding(10.dp), filterQuality = FilterQuality.None)
                Spacer(Modifier.height(16.dp))
            }
            // side by side: under each other they do not fit below the square
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                BigButton(tx("خروج از کاشی", "Leave Kashi"), first = false, size = 20) { pairing.close(); Kashi.leaving.value = true }
                // in the other language: who needs it cannot read the one that is on
                BigButton(if (Tongue.english) "فارسی" else "English", first = false, size = 20) { parts.speak(if (Tongue.english) Tongue.FA else Tongue.EN) }      // fa
            }
        }
    }
}

/** The ways out, for whoever looks after the box: two presses from the home screen, and Back or the first button undoes it. */
@Composable private fun LeaveScreen(box: AndroidBox) {
    var trouble by remember { mutableStateOf<String?>(null) }
    fun go(what: String) { trouble = box.setup(what); if (trouble == null) Kashi.leaving.value = false }
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
        Say(tx("خروج از کاشی", "Leave Kashi"), 38, bold = true)
        Say(trouble ?: tx("کاشی پاک نمی‌شود. با باز کردن دوباره‌اش، یا خاموش و روشن شدن باکس، برمی‌گردد.", "Kashi is not deleted. It comes back when you open it again, or when the box is turned off and on."), 22, center = true)
        Spacer(Modifier.height(6.dp))
        BigButton(tx("برگشت به کاشی", "Back to Kashi")) { Kashi.leaving.value = false }
        BigButton(tx("صفحه‌ی خود باکس", "The box’s own screen"), first = false) { go("leave") }
        BigButton(tx("تنظیمات تلویزیون", "TV settings"), first = false) { go("settings") }
        BigButton(tx("حذف کاشی", "Remove Kashi"), first = false) { go("remove") }
    }
}

/** One photo after another; the arrow the writing runs to goes to the next, the other to the one before. OK and Back leave. */
@Composable private fun <T> PhotosScreen(first: Int, list: () -> List<T>, read: (T) -> Bitmap?, close: () -> Unit) {
    val me = remember { FocusRequester() }
    var at by remember { mutableIntStateOf(first) }
    var turned by remember { mutableIntStateOf(0) }
    val photo by produceState<Bitmap?>(null, at) {
        val all = withContext(Dispatchers.IO) { list() }
        if (all.isEmpty()) close()
        else value = withContext(Dispatchers.IO) { read(all[Math.floorMod(at, all.size)]) } ?: value
    }
    LaunchedEffect(turned) { while (true) { delay(9_000); at++ } }
    Box(Modifier.fillMaxSize().background(Color.Black).focusRequester(me).always().onPreviewKeyEvent { e ->
        val left = if (Tongue.english) -1 else 1
        val step = when (e.nativeKeyEvent.keyCode) { KeyEvent.KEYCODE_DPAD_LEFT -> left; KeyEvent.KEYCODE_DPAD_RIGHT -> -left; KeyEvent.KEYCODE_DPAD_DOWN -> 1; KeyEvent.KEYCODE_DPAD_UP -> -1; else -> 0 }
        if (step != 0 && e.nativeKeyEvent.action == KeyEvent.ACTION_DOWN) { at += step; turned++ }
        step != 0
    }.clickable(remember { MutableInteractionSource() }, indication = null, onClick = close)) {
        photo?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
    }
    LaunchedEffect(Unit) { runCatching { me.requestFocus() } }
}

@Composable private fun MessageScreen(parts: Kashi.Parts, m: Kashi.Message, onSeen: () -> Unit, onCall: () -> Unit) {
    Aloud()
    LaunchedEffect(m) {
        if (m.ring) while (true) { bell(3); delay(180_000) }
        else if (m.brief) { bell(2); delay(60_000); onSeen() }
    }
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        if (!m.brief) Say(if (m.reminder != null) tx("یادآور", "Reminder") else tx("پیام از ${m.from}", "Message from ${m.from}"), 26)
        Spacer(Modifier.height(16.dp))
        Say(m.text, if (m.text.length < 80) 52 else 34, bold = true, center = true)
        // one that waited for the TV says since when
        if (m.mail != null && parts.clock.ms() - m.mail.at > 600_000) { Spacer(Modifier.height(12.dp)); Say(sentAt(m.mail.at, parts.clock.ms(), parts.clock.zone), 22) }
        Spacer(Modifier.height(36.dp))
        BigButton(if (m.brief) tx("باشه", "OK") else tx("دیدم", "Got it"), onClick = onSeen)
        if (m.mail != null) { Spacer(Modifier.height(20.dp)); BigButton(tx("به من زنگ بزن", "Call me"), first = false, size = 24, onClick = onCall) }
    }
}

/** Light while it is the one OK presses. [first]: it is that one when the screen opens, or from the moment this is so. */
@Composable internal fun BigButton(label: String, first: Boolean = true, size: Int = 28, modifier: Modifier = Modifier, center: Boolean = false, onClick: () -> Unit) {
    val look = LocalLook.current
    val me = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    Box(modifier.focusRequester(me).always().onFocusChanged { focused = it.isFocused }.clip(TV_SHAPE).background(if (focused) look.selected else look.surface)
        .border(3.dp, if (focused) look.edge else Color.Transparent, TV_SHAPE)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)
        .padding(horizontal = (size + 4).dp, vertical = (size / 3 + 1).dp), if (center) Alignment.Center else Alignment.TopStart) { Say(label, size, color = if (focused) look.selectedText else look.text, bold = true) }
    if (first) LaunchedEffect(Unit) { runCatching { me.requestFocus() } }
}

internal fun qr(text: String): Bitmap? = runCatching {
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 2))
    val px = IntArray(m.width * m.height) { i -> if (m.get(i % m.width, i / m.width)) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
    Bitmap.createBitmap(px, m.width, m.height, Bitmap.Config.RGB_565)
}.getOrNull()
