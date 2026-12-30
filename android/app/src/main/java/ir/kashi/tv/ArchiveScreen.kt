package ir.kashi.tv

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.zIndex
import java.util.concurrent.Executors
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** They wait for the net more than they work, and must hold up nothing else. */
private val POSTERS = Executors.newFixedThreadPool(4) { Thread(it, "posters").apply { isDaemon = true; priority = Thread.MIN_PRIORITY } }.asCoroutineDispatcher()

private const val ACROSS = 6
/** Before the name of what the TV goes back to: it was in the row of what one goes on with, and not in the shelf below. */
private const val ON = "+"

/** Asks for the focus until what is to have it is there. */
private suspend fun takes(who: FocusRequester) { repeat(20) { withFrameNanos { }; if (runCatching { who.requestFocus() }.isSuccess) return } }

/** The user's own archive: what one goes on with, and all of it, by its posters. Only what is seen is drawn: there may be thousands. */
@Composable internal fun ArchiveScreen(parts: Kashi.Parts, at: Cinema.At) {
    val cinema = parts.cinema; val archive = cinema.archive
    val shown by archive.shown.collectAsState()
    val changed by archive.changed.collectAsState()
    var trouble by remember(at.path, at.item) { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    fun act(what: () -> String?) { scope.launch { trouble = withContext(Dispatchers.IO) { what() } ?: "" } }
    LaunchedEffect(Unit) { withContext(Dispatchers.IO) { archive.load(); archive.due(opened = true) } }
    val all = shown?.all
    val open = all?.item(at.path)
    LaunchedEffect(shown == null, open == null, all == null) {
        if (shown == null && !archive.set) cinema.screen.value = Cinema.At()                                    // taken off by a phone
        else if (at.path.isNotEmpty() && all != null && open == null) cinema.screen.value = at.copy(path = "")  // no longer in it
    }
    if (open != null) return Scaled { ItemPanel(cinema, open, changed, trouble, ::act) }
    val rows = remember(all, at.item) { all?.items.orEmpty().filter { at.item.isEmpty() || it.group == at.item }.chunked(ACROSS) }
    val next = remember(all, at.item, changed) { if (at.item.isEmpty()) archive.next().take(ACROSS) else emptyList() }
    val groups = all?.groups.orEmpty().takeIf { it.size > 1 }.orEmpty()

    Scaled {
        val tab = remember { FocusRequester() }; val first = remember(at.item) { FocusRequester() }
        val back = rows.indexOfFirst { r -> r.any { it.id == at.from } }
        // the first of what one goes on with, or what was looked at just now
        val to = when { at.from.startsWith(ON) && next.any { ON + it.first.id == at.from } -> at.from; back >= 0 -> at.from; next.isNotEmpty() -> ON + next[0].first.id; else -> rows.firstOrNull()?.firstOrNull()?.id }
        val above = 2 + (if (groups.isNotEmpty()) 1 else 0) + (if (trouble.isNotEmpty()) 1 else 0) + (if (next.isNotEmpty()) 2 else 0)
        val list = rememberLazyListState(if (back > 0) above + back else 0)
        LazyColumn(Modifier.fillMaxSize(), list, PaddingValues(horizontal = 48.dp, vertical = 27.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item("name") { Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Say(all?.name?.ifEmpty { null } ?: tx("آرشیو من", "My archive"), 30, Modifier.weight(1f), bold = true, lines = 1)
                if (all != null) Say(tx("${Names.digits(all.items.size)} فیلم و سریال", "Films and series: ${all.items.size}"), 16)
            } }
            item("tabs") { PlaceTabs(cinema, Archive.PLACE, tab) }
            if (groups.isNotEmpty()) item("groups") { LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                item("") { PlaceTab(tx("همه", "All"), at.item.isEmpty()) { cinema.screen.value = Cinema.At(Archive.PLACE) } }
                items(groups, key = { it }) { g -> PlaceTab(g, at.item == g) { cinema.screen.value = Cinema.At(Archive.PLACE, item = g) } }
            } }
            if (trouble.isNotEmpty()) item("trouble") { Say(trouble, 19, bold = true) }
            if (all == null) item("none") { shown?.said.let { said ->
                if (said == null) Say(tx("کمی صبر کن…", "Wait a moment…"), 22)
                else Column(Modifier.fillMaxWidth().padding(top = 50.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Drawing(Draw.FILM, 74, LocalLook.current.header.copy(alpha = .45f))
                    Say("$said", 24, bold = true, center = true)
                    BigButton(tx("دوباره", "Try again"), first = false, size = 24) { act { archive.look().optString("error").ifEmpty { null } } }
                }
            } }
            if (next.isNotEmpty()) {
                item("on") { Say(tx("ادامه بده", "Continue watching"), 20, bold = true) }
                item("next") { PosterRow(next.size) { n, m ->
                    val (i, p) = next[n]; val far = archive.far(p.id)?.takeIf { !it.third }
                    PosterCard(archive, i, if (i.film != null) far?.let { tx("${Names.time(maxOf(0, it.second - it.first))} مانده", "${Names.time(maxOf(0, it.second - it.first))} left") } ?: "" else archive.partOf(i, p),
                        far?.takeIf { it.second > 0 }?.let { it.first.toFloat() / it.second }, m.then(if (to == ON + i.id) Modifier.focusRequester(first) else Modifier)) {
                        cinema.screen.value = at.copy(from = ON + i.id); act { cinema.play(p.id, "", "", "", start = false) }
                    }
                } }
                item("all") { Say(tx("همه", "All"), 20, bold = true) }
            }
            itemsIndexed(rows, key = { _, r -> r[0].id }) { _, r -> PosterRow(r.size) { n, m ->
                val i = r[n]
                PosterCard(archive, i, noteOf(archive, i), i.film?.let { archive.far(it.id) }?.let { (a, l, seen) -> if (seen) 1f else if (l > 0) a.toFloat() / l else null } ?: if (i.film == null && archive.seen(i)) 1f else null,
                    m.then(if (to == i.id) Modifier.focusRequester(first) else Modifier)) { cinema.screen.value = at.copy(path = i.id, from = i.id) }
            } }
        }
        LaunchedEffect(at.item, all == null) { if (to != null) takes(first) else takes(tab) }
    }
}

/** What stands under its name: its year, or how many parts it has. */
private fun noteOf(archive: Archive, i: Catalogue.Item): String = when {
    i.film == null && archive.seen(i) -> tx("همه را دیده‌ای", "All watched")
    i.film == null -> tx("${Names.digits(i.parts.size)} قسمت", "Episodes: ${i.parts.size}")
    archive.far(i.film.id)?.third == true -> tx("دیده شده", "Watched")
    i.year > 0 -> Names.digits(i.year)
    else -> ""
}

@Composable private fun PosterRow(size: Int, card: @Composable (n: Int, modifier: Modifier) -> Unit) =
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        for (n in 0 until size) card(n, Modifier.weight(1f))
        repeat(ACROSS - size) { Spacer(Modifier.weight(1f)) }
    }

/** Its poster, or its name where there is none. */
@Composable private fun Poster(archive: Archive, i: Catalogue.Item, modifier: Modifier, ink: Color) {
    val picture by produceState<Bitmap?>(null, i.id, i.poster) {
        value = if (i.poster.isEmpty()) null else withContext(POSTERS) { runCatching { archive.poster(i.id)?.let { BitmapFactory.decodeFile(it.path, BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 }) } }.getOrNull() }
    }
    Box(modifier.background(ink.copy(alpha = .08f)), contentAlignment = Alignment.Center) {
        val p = picture
        if (p != null) Image(p.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Drawing(Draw.FILM, 54, ink.copy(alpha = .5f))
    }
}

@Composable private fun PosterCard(archive: Archive, i: Catalogue.Item, note: String, part: Float?, modifier: Modifier, onClick: () -> Unit) {
    val look = LocalLook.current
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.05f else 1f, label = "focus")
    val shape = RoundedCornerShape(14.dp); val ink = if (focused) look.selectedText else look.text
    Column(modifier.always().zIndex(if (focused) 1f else 0f).scale(scale).onFocusChanged { focused = it.isFocused }.clip(shape).background(if (focused) look.selected else look.surface)
        .border(if (focused) 4.dp else 1.dp, if (focused) look.edge else look.text.copy(alpha = .14f), shape)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)) {
        Box(Modifier.fillMaxWidth().height(190.dp)) {
            Poster(archive, i, Modifier.fillMaxSize(), ink)
            part?.let { CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) { Track(it, Modifier.align(Alignment.BottomCenter).padding(8.dp).fillMaxWidth().height(6.dp), Color.White) } }
        }
        val chosen by Kashi.letters.collectAsState()
        Column(Modifier.fillMaxWidth().height((58 * Letters.of(chosen)).dp).padding(horizontal = 9.dp, vertical = 5.dp)) {
            Say(i.title, 16, color = ink, bold = true, lines = 1)
            if (note.isNotEmpty()) Say(note, 13, color = ink.copy(alpha = .8f), lines = 1)
        }
    }
}

/** One film from near, or a series with its parts. The first button plays what comes next. */
@Composable private fun ItemPanel(cinema: Cinema, of: Catalogue.Item, changed: Int, trouble: String, act: (() -> String?) -> Unit) {
    val archive = cinema.archive
    val main = remember { FocusRequester() }
    val turn = remember(of, changed) { archive.turn(of) }
    val part = turn ?: of.parts.first(); val from = remember(of, changed) { archive.at(part.id) }
    var season by remember(of.id) { mutableIntStateOf(maxOf(0, of.seasons.indexOfFirst { part in it.parts })) }
    fun play(id: String, start: Boolean = false) = act { cinema.play(id, "", "", "", start) }
    val films by cinema.films.changed.collectAsState()
    val here = remember(of, films) { cinema.films.list().filter { it.arrived > 0 }.map { it.of }.toSet() }
    Row(Modifier.fillMaxSize().padding(horizontal = 48.dp), horizontalArrangement = Arrangement.spacedBy(34.dp)) {
        Column(Modifier.width(240.dp).fillMaxHeight().padding(vertical = 36.dp), verticalArrangement = Arrangement.Center) {
            Poster(archive, of, Modifier.fillMaxWidth().height(360.dp).clip(TV_SHAPE), LocalLook.current.text)
        }
        LazyColumn(Modifier.weight(1f).fillMaxHeight(), contentPadding = PaddingValues(vertical = 36.dp), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
            item("about") { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Say(of.title, 30, bold = true, lines = 2)
                listOfNotNull(of.year.takeIf { it > 0 }?.let { Names.digits(it) }, of.group.ifEmpty { null }, if (of.film == null) noteOf(archive, of) else if (of.film.id in here) HERE.toString() else null).ifEmpty { null }?.let { Say(it.joinToString(" · "), 18) }
                if (of.about.isNotEmpty()) Say(of.about, 18, lines = 4)
                if (trouble.isNotEmpty()) Say(trouble, 19, bold = true)
            } }
            item("play") { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                val name = if (of.film != null) "" else ": " + archive.partOf(of, part)
                BigButton(if (from >= Archive.LITTLE) tx("ادامه$name از ${Names.time(from)}", "Continue$name from ${Names.time(from)}") else tx("پخش$name", "Play$name"), first = false, size = 26, modifier = Modifier.focusRequester(main)) { play(part.id) }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (from >= Archive.LITTLE) BigButton(tx("از اول", "Start over"), first = false, size = 22) { play(part.id, start = true) }
                    BigButton(tx("برگشت", "Back"), first = false, size = 22) { cinema.back() }
                }
            } }
            if (of.seasons.size > 1) item("seasons") { LazyRow(state = rememberLazyListState(maxOf(0, season - 1)), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                itemsIndexed(of.seasons) { n, s -> PlaceTab(s.name, season == n) { season = n } }
            } }
            if (of.film == null) itemsIndexed(of.seasons[season].parts, key = { _, p -> p.id }) { _, p -> PartRow(p.title, archive.far(p.id), p === turn, p.id in here) { play(p.id) } }
        }
    }
    LaunchedEffect(Unit) { takes(main) }
}

/** It was kept: it plays with no internet. */
private val HERE = Words("روی باکس", "On the box")

/** One part of a series. [turn]: it is the one to go on with. [here]: it is kept on the box. */
@Composable private fun PartRow(title: String, far: Triple<Long, Long, Boolean>?, turn: Boolean, here: Boolean, onClick: () -> Unit) {
    val look = LocalLook.current
    var focused by remember { mutableStateOf(false) }
    val ink = if (focused) look.selectedText else look.text
    Row(Modifier.fillMaxWidth().always().onFocusChanged { focused = it.isFocused }.clip(TV_SHAPE).background(if (focused) look.selected else look.surface).border(3.dp, if (focused || turn) look.edge else Color.Transparent, TV_SHAPE)
        .clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick).padding(horizontal = 20.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Drawing(Draw.PLAY, 22, ink)
        Say(title, 20, Modifier.weight(1f), color = ink, bold = true, lines = 1)
        if (here) Say("$HERE", 16, color = ink)
        if (far?.third == true) Say(tx("دیده شده", "Watched"), 16, color = ink)
        else if (far != null && far.first >= Archive.LITTLE) Say(tx("تا ${Names.time(far.first)}", "Up to ${Names.time(far.first)}"), 16, color = ink)
    }
}
