package ir.kashi.live

import android.media.session.MediaSession
import java.lang.reflect.Field
import java.lang.reflect.InvocationTargetException
import java.util.concurrent.ExecutorService

/**
 * What kashi-live keeps private and [Phone] needs all the same. Every such name stands here and nowhere else, and
 * InsideTest looks each one up: a newer kashi-live that has it no more is noticed while Kashi is built, not on the TV.
 * There it would be an exception, which the phone is told as an answer.
 */
internal object Inside {
    private val all = ArrayList<Lazy<Any>>()

    /** What is not there, or is something else by now. */
    fun missing(): List<String> = all.mapNotNull { runCatching { it.value }.exceptionOrNull()?.toString() }

    /** [type]: null where only whether there is one is asked. */
    class Var<T>(of: Class<*>, name: String, type: Class<*>?) {
        private val field: Lazy<Field> = lazy {
            of.getDeclaredField(name).also { if (type != null && it.type != type) throw NoSuchFieldException("$name of ${of.simpleName} is a ${it.type.name}"); it.isAccessible = true }
        }
        init { all += field }

        @Suppress("UNCHECKED_CAST")
        operator fun get(o: Any): T = field.value.get(o) as T
        operator fun set(o: Any, v: T) = field.value.set(o, v)
    }

    class Fun(of: Class<*>, name: String, vararg takes: Class<*>) {
        private val method = lazy { of.getDeclaredMethod(name, *takes).also { it.isAccessible = true } }
        init { all += method }

        operator fun invoke(o: Any, vararg with: Any?) {
            try { method.value.invoke(o, *with) } catch (e: InvocationTargetException) { throw e.targetException }
        }
    }

    private val TV = MainActivity::class.java
    private val SCREEN = PlayerScreen::class.java
    private val INT = Int::class.javaPrimitiveType!!
    private val YES = Boolean::class.javaPrimitiveType!!

    // ---- its list of channels
    private val page8 = lazy<Any> { Class.forName("ir.kashi.live.MainActivityKt").getDeclaredField("PAGE").also { it.isAccessible = true }.getInt(null) }.also { all += it }
    /** How many channels a page of the list has. */
    val perPage get() = page8.value as Int
    val home = Var<BrowseScreen>(TV, "home", BrowseScreen::class.java)
    val library = Var<Library>(TV, "library", Library::class.java)
    val filter = Var<String>(TV, "filter", String::class.java)
    /** Which part of the favourites is shown. */
    val group = Var<Int>(TV, "group", INT)
    val page = Var<Int>(TV, "page", INT)
    /** The favourites or the last seen ones, as they were when one of them was chosen. */
    val ids = Var<List<String>?>(TV, "selectionIds", List::class.java)
    /** The page that is shown. With one of the viewer's own channels on it, a channel to be played is taken from it and not looked up again. */
    val rows = Var<List<Channel>>(TV, "pageRows", List::class.java)
    /** What was on by the guide when that was looked for. These two are its [worker]'s alone. */
    val liveHits = Var<List<Channel>?>(TV, "liveHits", List::class.java)
    val liveKey = Var<Pair<String, String>?>(TV, "liveKey", Pair::class.java)
    /** Its catalogue, once the list was there, and what stands first in that for the search at hand: the [worker]'s too. */
    val database = Var<Catalog?>(TV, "database", Catalog::class.java)
    val first = Var<List<String>>(Catalog::class.java, "preferred", List::class.java)
    val worker = Var<ExecutorService>(TV, "worker", ExecutorService::class.java)
    val resultPending = Var<Boolean>(TV, "resultPending", YES)
    val pendingPlay = Var<Boolean>(TV, "pendingPlay", YES)
    /** There is a newer file of channels. It is taken with [adoptMirror], and only while nothing lies over the list. */
    val mirrorPending = Var<Boolean>(TV, "mirrorPending", YES)
    val adoptMirror = Fun(TV, "adoptMirror")
    /** (page, the card to play or null, the card to focus or null, more letters may follow) */
    val request = Fun(TV, "request", INT, Int::class.javaObjectType, Int::class.javaObjectType, YES)

    // ---- what may lie over it
    val player = Var<PlayerScreen?>(TV, "player", SCREEN)
    val keyboard = Var<TvKeyboard?>(TV, "keyboard", TvKeyboard::class.java)
    val panel = Var<Panel?>(TV, "panel", Panel::class.java)
    val files = Var<ImportPanel?>(TV, "files", ImportPanel::class.java)
    val sheet = Var<SchedulePanel?>(TV, "sheet", SchedulePanel::class.java)
    val quick = Var<QuickList?>(TV, "quick", QuickList::class.java)
    /** The channel was chosen in the guide, and is left to it. */
    val fromGuide = Var<Any?>(TV, "returnToGuide", null)

    // ---- the channel that is on
    val channel = Var<Channel?>(SCREEN, "channel", Channel::class.java)
    val sources = Var<List<Source>>(SCREEN, "sources", List::class.java)
    /** It tries one source after the other, and takes no key meanwhile. */
    val checking = Var<Boolean>(SCREEN, "checking", YES)
    /** (which of the sources) */
    val tune = Fun(SCREEN, "tune", INT)
    val markFavorite = Fun(SCREEN, "markFavorite", YES)
    val session = Var<MediaSession>(Playback::class.java, "session", MediaSession::class.java)
}
