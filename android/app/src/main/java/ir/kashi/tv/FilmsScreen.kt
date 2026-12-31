package ir.kashi.tv

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.os.SystemClock
import android.view.KeyEvent
import android.view.ViewGroup
import androidx.annotation.OptIn
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Image
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.zIndex
import androidx.core.content.res.ResourcesCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import java.io.File
import java.util.concurrent.Executors
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Small drawings on a field of 24 x 24. */
internal object Draw {
    const val FOLDER = "M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"
    const val FILM = "M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"
    const val SOUND = "M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"
    const val VOICE = "M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z"
    const val PICTURE = "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"
    const val FILE = "M6 2c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6H6zm7 7V3.5L18.5 9H13z"
    const val PLAY = "M8 5v14l11-7z"
    const val PAUSE = "M6 19h4V5H6v14zm8-14v14h4V5h-4z"
    fun of(kind: String) = when (kind) { Names.FOLDER -> FOLDER; Names.VIDEO -> FILM; Names.SOUND -> SOUND; Names.PICTURE -> PICTURE; else -> FILE }
}

@Composable internal fun Drawing(d: String, size: Int, color: Color, modifier: Modifier = Modifier) {
    val path = remember(d) { PathParser().parsePathString(d).toPath() }
    Canvas(modifier.size(size.dp)) { val k = this.size.width / 24f; scale(k, k, pivot = androidx.compose.ui.geometry.Offset.Zero) { drawPath(path, color) } }
}

/** One at a time and in a thread of its own: a hundred films waiting for their pictures must hold up nothing else. */
private val PICTURES = Executors.newSingleThreadExecutor { Thread(it, "pictures").apply { isDaemon = true; priority = Thread.MIN_PRIORITY } }.asCoroutineDispatcher()

private val KEEP = mapOf(Films.SEEN to Words("بعد از دیدن", "after watching"), "2d" to Words("۲ روز بعد", "after 2 days"), "7d" to Words("یک هفته بعد", "after a week"), Films.NEVER to Words("خودم پاک می‌کنم", "I’ll do it myself"))

/** When it goes, as a sentence. */
private fun goes(f: Films.Film, now: Long): String {
    val until = f.until ?: return if (f.keep == Films.SEEN) tx("بعد از دیدن پاک می‌شود", "Deleted after watching") else tx("می‌ماند تا خودت پاکش کنی", "Stays until you delete it")
    val minutes = maxOf(1, (until - now + 59_999) / 60_000)
    return when {
        minutes > 48 * 60 -> tx("${Names.digits((minutes + 719) / 1440)} روز دیگر پاک می‌شود", "Deleted in ${Names.digits((minutes + 719) / 1440)} days")
        minutes > 90 -> tx("${Names.digits((minutes + 30) / 60)} ساعت دیگر پاک می‌شود", "Deleted in ${Names.digits((minutes + 30) / 60)} hours")
        else -> tx("تا ${Names.digits(minutes)} دقیقه‌ی دیگر پاک می‌شود", "Deleted within ${Names.digits(minutes)} min")
    }
}

/** What one card stands for: a film of Kashi's, or a file or folder of a place. [part]: how much of it was seen, or has come. */
private class Card(val key: String, val kind: String, val title: String, val note: String, val part: Float?, val file: File?, val film: Films.Film? = null, val size: Long = 0, val at: Long = 0)

private const val COLUMNS = 4
private const val PAGE = 60

/** Kashi's own films, and the files of every place: large pictures, and nothing to know before. */
@Composable internal fun FilmsScreen(parts: Kashi.Parts, at: Cinema.At) {
    if (at.place == Archive.PLACE) return ArchiveScreen(parts, at)
    val cinema = parts.cinema
    val places by cinema.places.now.collectAsState()
    val changed by cinema.films.changed.collectAsState()
    var trouble by remember(at.place, at.path) { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    /** Off the screen's own thread: a flash may take its time. */
    fun act(what: () -> String?) { scope.launch { trouble = withContext(Dispatchers.IO) { what() } ?: "" } }
    // once a second while something is on its way, or an answer about the files is waited for
    val beat by produceState(0, changed, at.place) { while (true) { delay(1_000); if (cinema.films.list().any { it.arrived == 0L } || (at.place.isNotEmpty() && !cinema.places.may())) value++ } }
    val mine = remember(changed, beat, places) { cinema.films.list().map { card(it, cinema, parts.clock.ms()) } }
    val may by produceState(true, at.place, beat) { value = at.place.isEmpty() || withContext(Dispatchers.IO) { cinema.places.allow() } }
    var again by remember { mutableIntStateOf(0) }
    // nothing until it is read: the cards of the folder before would take the focus for this one's, and with them it would be gone.
    // Without it Android spends the next OKs on finding a new one, and a slow flash is read after that
    val there by key(at.place, at.path, again) { produceState<List<Card>?>(null, may, places) {
        value = if (at.place.isEmpty() || !may) null else withContext(Dispatchers.IO) { cardsOf(cinema, at.place, at.path) }
    } }
    val slow by produceState(false, at.place, at.path) { value = false; delay(400); value = true }
    val cards = if (at.place.isEmpty()) mine else there
    val open = cards?.firstOrNull { it.key == at.item }
    LaunchedEffect(at.item, cards) { if (at.item.isNotEmpty() && cards != null && open == null) cinema.screen.value = at.copy(item = "", sure = false) }

    if (open != null) return Scaled {
        FilmPanel(cinema, at, open, parts.clock.ms(), trouble, ::act) { again++ }
    }
    Scaled {
        val first = remember(at.place, at.path) { FocusRequester() }
        val tab = remember { FocusRequester() }
        var most by remember(at.place, at.path) { mutableIntStateOf(PAGE) }
        val start = cards?.indexOfFirst { it.key == at.from }?.takeIf { it >= 0 } ?: 0
        if (start >= most) most = (start / PAGE + 1) * PAGE
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 48.dp, vertical = 27.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Say(at.path.substringAfterLast('/').ifEmpty { tx("فیلم‌ها و فایل‌ها", "Films and files") }, 30, Modifier.weight(1f), bold = true, lines = 1)
                places.firstOrNull { it.id == at.place.ifEmpty { Films.BOX } }?.let { Room(it) }
            }
            PlaceTabs(cinema, at.place, tab)
            if (trouble.isNotEmpty()) Say(trouble, 19, bold = true)
            when {
                !may -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Say(tx("برای دیدن فایل‌ها، کاشی یک اجازه می‌خواهد.", "Kashi needs a permission to see the files."), 22)
                    BigButton(tx("اجازه بده", "Allow"), size = 22) { act { parts.box.setup("files") } }
                }
                cards == null -> if (slow) Say(tx("کمی صبر کن…", "Wait a moment…"), 22)
                cards.isEmpty() -> Column(Modifier.fillMaxWidth().padding(top = 70.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Drawing(if (at.place.isEmpty()) Draw.FILM else Draw.FOLDER, 74, LocalLook.current.header.copy(alpha = .45f))
                    Say(if (at.place.isEmpty()) tx("هنوز فیلمی نیست", "No films yet") else tx("این‌جا چیزی نیست", "Nothing here"), 28, bold = true)
                    if (at.place.isEmpty()) Say(tx("در گوشی «فیلم» را بزن و لینک یا فیلم بفرست، یا یک فلش به باکس وصل کن.", "On the phone, tap “Films” and send a link or a film, or plug a USB drive into the box."), 20, center = true)
                }
                else -> cards.take(most).chunked(COLUMNS).forEachIndexed { y, row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        row.forEachIndexed { x, c ->
                            key(c.key) {
                                FilmCard(cinema, c, Modifier.weight(1f).then(if (y * COLUMNS + x == start) Modifier.focusRequester(first) else Modifier)) {
                                    when {
                                        c.kind == Names.FOLDER -> cinema.screen.value = Cinema.At(at.place, c.key)
                                        c.kind == Names.PICTURE -> act { cinema.play("", at.place, c.key, "", false) }
                                        else -> cinema.screen.value = at.copy(item = c.key)
                                    }
                                }
                            }
                        }
                        repeat(COLUMNS - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
            if (cards != null && cards.size > most) BigButton(tx("بیشتر", "More"), first = false, size = 22) { most += PAGE }
        }
        LaunchedEffect(at.place, at.path, cards == null, cards?.isEmpty()) {
            if (cards == null) return@LaunchedEffect                 // an OK too early must not lead out of here
            val to = if (cards.isEmpty()) tab else first
            repeat(10) { withFrameNanos { }; if (runCatching { to.requestFocus() }.isSuccess) return@LaunchedEffect }
        }
    }
}

private fun card(f: Films.Film, cinema: Cinema, now: Long): Card = Card(f.id, Names.kind(f.name), f.title,
    when (f.state) {
        Films.READY -> goes(f, now)
        Films.STOPPED -> tx("نشد", "Didn’t work")
        else -> if (f.size > 0) (if (f.state == Films.COMING) tx("می‌رسد: ", "Arriving: ") else tx("در راه: ", "On its way: ")) + Names.digits(f.got * 100 / f.size) + tx("٪", "%") else tx("در راه", "On its way")
    },
    if (f.arrived == 0L) (if (f.size > 0) f.got.toFloat() / f.size else null) else if (f.seen > 0) 1f else if (f.length > 0) f.at.toFloat() / f.length else null,
    if (f.arrived > 0) cinema.films.file(f) else null, f, f.size, f.at)

/** Not for the main thread. */
private fun cardsOf(cinema: Cinema, place: String, path: String): List<Card> {
    val p = cinema.places.find(place) ?: return emptyList()
    return Folder.list(p.root, path).orEmpty().filter { it.kind != Names.SUB }.map { e ->
        val mark = cinema.mark(place, e.path)?.takeIf { it.second > 0 }
        Card(e.path, e.kind, e.title, if (e.kind == Names.FOLDER) tx("پوشه", "Folder") else Names.size(e.size), mark?.let { it.first.toFloat() / it.second }, e.file, null, e.size, mark?.takeIf { it.first < it.second }?.first ?: 0)
    }
}

/** Free and all of it; null while Android has taken it away, as it does with its own storage for a moment when a flash comes or goes. */
private fun roomOf(p: Places.Place) = (p.root.usableSpace to p.root.totalSpace).takeIf { it.second > 0 }

/** How full a place is. */
@Composable private fun Room(p: Places.Place) {
    val look = LocalLook.current
    var room by remember(p) { mutableStateOf(roomOf(p)) }
    LaunchedEffect(p) { while (true) { delay(5_000); room = roomOf(p) } }
    val (free, total) = room ?: return
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Say(tx("${Names.size(free)} خالی از ${Names.size(total)}", "${Names.size(free)} free of ${Names.size(total)}"), 16)
        Track(1f - free.toFloat() / total, Modifier.width(190.dp).height(8.dp), look.header)
    }
}

@Composable internal fun Track(part: Float, modifier: Modifier, color: Color) =
    Box(modifier.clip(CircleShape).background(color.copy(alpha = .25f))) { Box(Modifier.fillMaxHeight().fillMaxWidth(part.coerceIn(0f, 1f)).clip(CircleShape).background(color)) }

/** Kashi's own films, the archive where there is one, and each place with files. [first]: its first one. */
@Composable internal fun PlaceTabs(cinema: Cinema, place: String, first: FocusRequester) {
    val places by cinema.places.now.collectAsState()
    val archive by cinema.archive.shown.collectAsState()
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        PlaceTab(tx("فیلم‌های من", "My films"), place.isEmpty(), Modifier.focusRequester(first)) { cinema.screen.value = Cinema.At() }
        if (archive != null) PlaceTab(tx("آرشیو من", "My archive"), place == Archive.PLACE) { cinema.screen.value = Cinema.At(Archive.PLACE) }
        for (p in places) PlaceTab(p.name.toString(), place == p.id) { cinema.screen.value = Cinema.At(p.id) }
    }
}

@Composable internal fun PlaceTab(name: String, on: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val look = LocalLook.current
    var focused by remember { mutableStateOf(false) }
    Box(modifier.always().onFocusChanged { focused = it.isFocused }.clip(CircleShape).background(if (focused) look.selected else look.surface)
        .border(if (on || focused) 2.dp else 0.dp, if (on || focused) look.edge else Color.Transparent, CircleShape)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick).padding(horizontal = 20.dp, vertical = 7.dp)) {
        Say(name, 19, color = if (focused) look.selectedText else look.text, bold = true)
    }
}

/** The picture out of a file, when it has one. */
@Composable private fun pictureOf(cinema: Cinema, file: File?, kind: String): Bitmap? {
    val b by produceState<Bitmap?>(null, file) {
        value = if (file == null || kind !in listOf(Names.VIDEO, Names.SOUND, Names.PICTURE)) null else withContext(PICTURES) { cinema.pictures.bitmap(file) }
    }
    return b
}

@Composable private fun FilmCard(cinema: Cinema, c: Card, modifier: Modifier, onClick: () -> Unit) {
    val look = LocalLook.current
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.04f else 1f, label = "focus")
    val shape = RoundedCornerShape(16.dp)
    val ink = if (focused) look.selectedText else look.text
    Column(modifier.always().zIndex(if (focused) 1f else 0f).scale(scale).onFocusChanged { focused = it.isFocused }.clip(shape).background(if (focused) look.selected else look.surface)
        .border(if (focused) 4.dp else 1.dp, if (focused) look.edge else look.text.copy(alpha = .14f), shape)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)) {
        Box(Modifier.fillMaxWidth().height(110.dp).background(ink.copy(alpha = .08f)), contentAlignment = Alignment.Center) {
            val picture = pictureOf(cinema, c.file, c.kind)
            if (picture != null) Image(picture.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Drawing(Draw.of(c.kind), 50, ink.copy(alpha = .6f))
            // in the way the films run, whatever way the letters do
            c.part?.let { CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) { Track(it, Modifier.align(Alignment.BottomCenter).padding(8.dp).fillMaxWidth().height(6.dp), Color.White) } }
        }
        val chosen by Kashi.letters.collectAsState()
        Column(Modifier.fillMaxWidth().height((66 * Letters.of(chosen)).dp).padding(horizontal = 11.dp, vertical = 6.dp)) {
            Say(c.title, 17, color = ink, bold = true, lines = 1)
            Say(c.note, 14, color = ink.copy(alpha = .8f), lines = 1)
        }
    }
}

/** One film from near: play it, say when it goes, or take it away. The first button is always the harmless one. */
@Composable private fun FilmPanel(cinema: Cinema, at: Cinema.At, c: Card, now: Long, trouble: String, act: (() -> String?) -> Unit, again: () -> Unit) {
    val f = c.film
    val place = cinema.places.find(at.place)
    val plays = Names.plays(c.file?.name ?: f?.name ?: "")
    fun play(start: Boolean) = act { if (f != null) cinema.play(f.id, "", "", "", start) else cinema.play("", at.place, c.key, "", start) }
    Row(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 36.dp), horizontalArrangement = Arrangement.spacedBy(34.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.width(370.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.fillMaxWidth().height(208.dp).clip(TV_SHAPE).background(LocalLook.current.surface), contentAlignment = Alignment.Center) {
                val picture = pictureOf(cinema, c.file, c.kind)
                if (picture != null) Image(picture.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Drawing(Draw.of(c.kind), 90, LocalLook.current.text.copy(alpha = .6f))
            }
            Say(c.title, 26, bold = true, lines = 3)
            Say(listOfNotNull(c.size.takeIf { it > 0 }?.let(Names::size), f?.takeIf { it.arrived > 0 }?.let { goes(it, now) }, f?.said?.ifEmpty { null }, c.note.takeIf { f != null && f.arrived == 0L && f.said.isEmpty() }).joinToString(" · "), 18, lines = 3)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (trouble.isNotEmpty()) Say(trouble, 19, bold = true)
            if (at.sure) {
                Say(tx("«${c.title}» پاک شود؟", "Delete “${c.title}”?"), 24, bold = true, lines = 3)
                if (f == null) Say(tx("تا یک هفته در سطل می‌ماند و از گوشی، در «فایل‌ها»، برمی‌گردد.", "It stays in the bin for a week. You can bring it back from the phone, in “Files”."), 18, lines = 2)
                BigButton(tx("نه", "No"), size = 26) { cinema.screen.value = at.copy(sure = false) }
                BigButton(tx("بله، پاک کن", "Yes, delete it"), first = false, size = 26) {
                    act {
                        (if (f != null) cinema.remove(f.id) else cinema.removeFile(at.place, c.key)).also { no ->
                            again()
                            cinema.screen.value = if (no == null) Cinema.At(at.place, at.path) else at.copy(sure = false)
                        }
                    }
                }
            } else {
                val ready = f == null || f.arrived > 0
                if (ready && c.at > 0 && c.part != null && c.part < 1f) {
                    BigButton(tx("ادامه از ${Names.time(c.at)}", "Continue from ${Names.time(c.at)}"), size = 26) { play(false) }
                    BigButton(tx("از اول", "Start over"), first = false, size = 26) { play(true) }
                } else if (ready) BigButton(if (c.kind == Names.APP) tx("نصب", "Install") else if (plays) tx("پخش", "Play") else tx("باز کردن", "Open"), size = 26) { play(false) }
                else if (f != null && f.said.isNotEmpty()) BigButton(tx("دوباره", "Try again"), size = 26) { act { cinema.again(f.id) } }
                if (f != null) BigButton(tx("کی پاک شود: ${KEEP[f.keep]}", "When to delete: ${KEEP[f.keep]}"), first = !ready && f.said.isEmpty(), size = 22) { cinema.keep(f.id, Films.KEEPS[(Films.KEEPS.indexOf(f.keep) + 1) % Films.KEEPS.size]) }
                if (f != null || place?.write == true) BigButton(tx("پاک کردن", "Delete"), first = false, size = 22) { cinema.screen.value = at.copy(sure = true) }
                BigButton(tx("برگشت", "Back"), first = false, size = 22) { cinema.back() }
            }
        }
    }
}

/** A film. OK stops it and lets it go on, left and right go back and forth, up and down open its few choices, Back leaves. [covered]: a message is over it. */
@OptIn(UnstableApi::class)
@Composable internal fun PlayerScreen(cinema: Cinema, show: Player.Show, covered: Boolean) {
    val player = cinema.player
    val now by player.now.collectAsState()
    val menu by cinema.menu.collectAsState()
    val me = remember { FocusRequester() }
    val scope = rememberCoroutineScope()
    var stirred by remember { mutableIntStateOf(0) }
    var bar by remember { mutableStateOf(true) }
    var trouble by remember { mutableStateOf("") }
    val over = now.ended || now.broken
    LaunchedEffect(stirred, now.paused) { bar = true; if (!now.paused) { delay(4_500); bar = false } }
    LaunchedEffect(menu, over, covered) { if (!menu && !over && !covered) repeat(10) { withFrameNanos { }; if (runCatching { me.requestFocus() }.isSuccess) return@LaunchedEffect } }
    // a message or a reminder: it waits, and goes on when it was read
    LaunchedEffect(covered) { if (covered && !now.paused) { player.pause(true); try { while (true) delay(60_000) } finally { player.pause(false) } } }
    LaunchedEffect(now.ended) { if (now.ended) { delay(300_000); player.close() } }

    val times = remember { longArrayOf(0, 0) }                      // the last press, and how many came one upon the other
    fun go(way: Int) {
        val t = SystemClock.uptimeMillis()
        if (t - times[0] < 120) return
        times[1] = if (t - times[0] < 700) times[1] + 1 else 0
        times[0] = t
        player.by(way * (if (times[1] < 5) 10_000L else if (times[1] < 15) 30_000L else 60_000L))
        stirred++
    }
    fun media(code: Int): Boolean {
        when (code) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK, KeyEvent.KEYCODE_SPACE -> player.toggle()
            KeyEvent.KEYCODE_MEDIA_PLAY -> player.pause(false)
            KeyEvent.KEYCODE_MEDIA_PAUSE -> player.pause(true)
            KeyEvent.KEYCODE_MEDIA_STOP -> player.close()
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_NEXT -> go(1)
            KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_PREVIOUS -> go(-1)
            else -> return false
        }
        stirred++
        return true
    }

    Box(Modifier.fillMaxSize().background(Color.Black).onPreviewKeyEvent { e -> e.nativeKeyEvent.let { it.action == KeyEvent.ACTION_DOWN && media(it.keyCode) } }) {
        AndroidView(factory = { ctx ->
            PlayerView(ctx).apply {
                useController = false
                descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                isFocusable = false
                keepScreenOn = true
                setShutterBackgroundColor(AndroidColor.BLACK)
                subtitleView?.apply {
                    setApplyEmbeddedStyles(false)
                    setStyle(CaptionStyleCompat(AndroidColor.WHITE, AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_OUTLINE, AndroidColor.BLACK,
                        runCatching { ResourcesCompat.getFont(ctx, com.irnetfree.vpn.R.font.vazirmatn_500) }.getOrNull()))
                    setFractionalTextSize(.062f)
                }
            }
        }, modifier = Modifier.fillMaxSize(), update = {
            it.player = player.exo
            // what is said stays to be read while the bar is there
            it.subtitleView?.setBottomPaddingFraction(if (over || !(bar || menu || now.paused)) SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION else if (menu) .3f else .2f)
        }, onRelease = { it.player = null })
        Box(Modifier.fillMaxSize().focusRequester(me).focusProperties { canFocus = !menu && !over && !covered }.onPreviewKeyEvent { e ->
            val k = e.nativeKeyEvent
            val code = k.keyCode
            if (code !in listOf(KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) return@onPreviewKeyEvent false
            if (k.action == KeyEvent.ACTION_DOWN) when (code) { KeyEvent.KEYCODE_DPAD_LEFT -> go(-1); KeyEvent.KEYCODE_DPAD_RIGHT -> go(1); else -> cinema.menu.value = true }
            true
        }.clickable(remember { MutableInteractionSource() }, indication = null) { player.toggle(); stirred++ })

        Scaled {
            Box(Modifier.fillMaxSize()) {
                if (show.file != null && Names.kind(show.file.name) == Names.SOUND) Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                    val picture = pictureOf(cinema, show.file, Names.SOUND)
                    if (picture != null) Image(picture.asImageBitmap(), null, Modifier.size(230.dp).clip(TV_SHAPE), contentScale = ContentScale.Crop) else Drawing(Draw.SOUND, 130, Color.White)
                }
                if (now.waiting && !over) { val slow by produceState(false) { delay(1_200); value = true }; if (slow) Say(if (now.away) tx("ارتباط قطع شد. وقتی برگردد، خودش ادامه پیدا می‌کند.", "The connection is gone. This goes on by itself when it is back.") else tx("کمی صبر کن…", "Wait a moment…"), 26, Modifier.align(Alignment.Center), color = Color.White, bold = true) }
                else if (now.paused && !menu && !over) Box(Modifier.align(Alignment.Center).size(110.dp).clip(CircleShape).background(Color(0x99000000)), contentAlignment = Alignment.Center) { Drawing(Draw.PLAY, 66, Color.White) }
                if (over) After(cinema, show, now, trouble, covered) { what -> scope.launch { trouble = withContext(Dispatchers.IO) { what() } ?: "" } }
                else if (bar || menu || now.paused) Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xe6000000))))
                    .padding(start = 48.dp, end = 48.dp, top = 60.dp, bottom = 27.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Say(show.title, 26, color = Color.White, bold = true, lines = 1)
                    if (now.said != null || trouble.isNotEmpty()) Say(trouble.ifEmpty { "${now.said}" }, 19, color = Color(0xffffd28a))
                    if (now.length > 0) CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            Say(Names.time(now.at), 20, color = Color.White)
                            Track(now.at.toFloat() / now.length, Modifier.weight(1f).height(9.dp), Color.White)
                            Say(Names.time(now.length), 20, color = Color.White)
                        }
                    }
                    if (menu) Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        BigButton(if (now.paused) tx("پخش", "Play") else tx("ادامه", "Continue"), size = 20) { cinema.menu.value = false; player.pause(false) }
                        BigButton(tx("از اول", "Start over"), first = false, size = 20) { cinema.menu.value = false; player.seek(0) }
                        if (now.subs.isNotEmpty()) BigButton(tx("زیرنویس: ", "Subtitles: ") + (now.subs.getOrNull(now.sub)?.toString() ?: tx("ندارد", "none")), first = false, size = 20) { player.sub(if (now.sub + 1 < now.subs.size) now.sub + 1 else -1) }
                        if (now.sounds.size > 1) BigButton(tx("صدا: ", "Sound: ") + (now.sounds.getOrNull(now.sound)?.toString() ?: ""), first = false, size = 20) { player.sound((now.sound + 1) % now.sounds.size) }
                        if (now.said != null && show.file != null) BigButton(tx("با برنامه‌ی دیگر", "In another app"), first = false, size = 20) { trouble = cinema.elsewhere() ?: "" }
                    }
                }
            }
        }
    }
}

/** The seconds between two parts of a series. */
private const val BETWEEN = 10

private val ARROWS = setOf(KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)

/** What comes after a film, or instead of one that does not play. The next part of a series comes by itself, unless somebody looks for something else here. */
@Composable private fun After(cinema: Cinema, show: Player.Show, now: Player.Now, trouble: String, covered: Boolean, act: (() -> String?) -> Unit) {
    val changed by cinema.films.changed.collectAsState()
    val film = remember(changed) { cinema.films.find(show.id) }
    val next by produceState<Cinema.Next?>(null, now.broken) { value = if (now.broken) null else withContext(Dispatchers.IO) { cinema.next() } }
    val goesOn by cinema.goesOn.collectAsState()
    var left by remember { mutableIntStateOf(BETWEEN) }; var chooses by remember { mutableStateOf(false) }
    val counts = goesOn && !chooses && next?.goesOn == true
    // under a message it waits as the film does
    LaunchedEffect(counts, covered) { if (counts && !covered && left > 0) { while (left > 0) { delay(1_000); left-- }; next?.let { n -> act { cinema.goOn(n) } } } }
    Column(Modifier.fillMaxSize().background(Color(0xd9000000)).padding(horizontal = 96.dp).onPreviewKeyEvent { e -> if (e.nativeKeyEvent.keyCode in ARROWS) chooses = true; false }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically)) {
        Say(if (now.broken) "${now.said ?: ""}" else tx("تمام شد", "The end"), 36, color = Color.White, bold = true, center = true)
        if (trouble.isNotEmpty()) Say(trouble, 20, color = Color(0xffffd28a), center = true)
        if (!now.broken && film?.keep == Films.SEEN) Say(tx("این فیلم تا نیم ساعت دیگر خودش پاک می‌شود.", "This film will be deleted by itself in half an hour."), 22, color = Color.White)
        val n = next
        if (counts && trouble.isEmpty()) Say(if (left > 0) tx("${Names.digits(left)} ثانیه‌ی دیگر قسمت بعدی خودش می‌آید", "The next episode starts in $left seconds") else tx("کمی صبر کن…", "Wait a moment…"), 24, color = Color.White, center = true)
        // both may be the first: which it is, is known a moment later
        if (n != null) BigButton(tx("بعدی: ${n.title.take(40)}", "Next: ${n.title.take(40)}"), size = 24) { act { n.play() } }
        key(n == null) { BigButton(tx("برگشت", "Back"), first = n == null, size = 24) { cinema.player.close() } }
        if (!now.broken && film?.keep == Films.SEEN) BigButton(tx("نگهش دار", "Keep it"), first = false, size = 24) { cinema.films.stay(film) }
        if (!now.broken) BigButton(tx("دوباره از اول", "Play again"), first = false, size = 24) { cinema.player.pause(false) }
        else if (show.file != null) BigButton(tx("با برنامه‌ی دیگر باز کن", "Open in another app"), first = false, size = 24) { act { cinema.elsewhere() } }
        if (n?.goesOn == true) BigButton(if (goesOn) tx("بعدی خودش بیاید: بله", "Play the next by itself: yes") else tx("بعدی خودش بیاید: نه", "Play the next by itself: no"), first = false, size = 24) { cinema.goesOn(!goesOn) }
    }
}
