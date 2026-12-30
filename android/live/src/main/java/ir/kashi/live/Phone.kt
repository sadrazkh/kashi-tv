package ir.kashi.live

import android.app.Activity
import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.graphics.Bitmap
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inspector.WindowInspector
import android.widget.EditText
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicInteger

/** A sentence for whoever asked: kashi-live's own liveText is in the TV's language alone. */
internal data class Words(val fa: String, val en: String) {
    fun said(lang: String) = if (lang == EN) en else fa

    companion object {
        const val FA = "fa"
        const val EN = "en"
        val ALL = setOf(FA, EN)
    }
}

/** Where Kashi's process asks this one for its phones: nothing but [call], and for Kashi alone (android/live's manifest). */
class PhoneDoor : ContentProvider() {
    override fun onCreate() = true                 // made before the application is: nothing may be touched yet
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle = Phone.answer(method, arg)
    override fun query(uri: Uri, projection: Array<String>?, selection: String?, args: Array<String>?, order: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, args: Array<String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<String>?) = 0
}

/**
 * The live TV from the phones (docs/api.md), in its own process beside kashi-live, which has no way in for others:
 * its lists are read as it reads them ([Lists]), and what is on is changed by the TV's own list and keys, so that the
 * remote, the TV and the phone always go on from the same place. What is private in it is reached by [Inside].
 */
object Phone {
    /** The answer: JSON, with "error" in it when it did not work, or a picture. */
    const val JSON = "json"
    /** Beside "error": the same in the other language. */
    const val TWIN = "twin"
    const val PICTURE = "picture"

    /** Said to the user. */
    private class Trouble(val words: Words) : Exception(words.fa)

    private lateinit var app: Application
    private val up = CountDownLatch(1)
    private val main = Handler(Looper.getMainLooper())

    // the main thread's
    private var tv: MainActivity? = null
    private val screens = LinkedHashSet<Activity>()
    private var front: Activity? = null
    private var engine: LiveEngine? = null
    private var said = ""
    /** A channel, and the list it was chosen from. */
    private class Seen(val id: String, val scope: String, val words: String)
    private var on: Seen? = null
    private var before: Seen? = null

    /** Once in the process, after the VPN's way is there (LiveWay). */
    fun take(app: Application) {
        this.app = app
        app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityCreated(a: Activity, state: Bundle?) { screens += a; if (a is MainActivity) { tv = a; a.prepareScreen = { listen(a, it) } } }
            override fun onActivityResumed(a: Activity) { front = a }
            override fun onActivityPaused(a: Activity) { if (front === a) front = null }
            override fun onActivityDestroyed(a: Activity) { screens -= a; if (tv === a) { tv = null; engine = null } }
            override fun onActivityStarted(a: Activity) {}
            override fun onActivityStopped(a: Activity) {}
            override fun onActivitySaveInstanceState(a: Activity, state: Bundle) {}
        })
        up.countDown()
    }

    /** A player screen, as it is made: what it says over the picture and each channel that comes on are heard from here on. */
    private fun listen(a: MainActivity, screen: PlayerScreen) {
        said = ""; engine = null
        val make = screen.engineFactory
        screen.engineFactory = { surface, status, playing ->
            val real = make(surface, { said = it; status(it) }, playing).also { engine = it }
            object : LiveEngine by real {
                override fun start(name: String, sources: List<Source>) { runCatching { note(a, screen) }; real.start(name, sources) }
            }
        }
    }

    /** kashi-live's own "last channel" is a place in the list, and gone with the list: this one is a channel. */
    private fun note(a: MainActivity, screen: PlayerScreen) {
        val id = Inside.channel[screen]?.id ?: return
        val guide = Inside.fromGuide[a] != null
        if (id != on?.id) before = on
        val from = Inside.filter[a].takeUnless { guide || it in Lists.ANEW }
        on = Seen(id, from ?: "", if (from == null) "" else wordsOn(a))
    }

    private fun wordsOn(a: MainActivity) = Inside.home[a].input.text.toString().trim()

    // ---- the calls, on Android's threads for them

    /** "lang" in [arg]: the language of whoever asks, which need not be the TV's. */
    fun answer(what: String, arg: String?): Bundle {
        val out = Bundle()
        val o = runCatching { JSONObject(arg ?: "{}") }.getOrDefault(JSONObject()); val lang = o.optString("lang")
        try {
            if (!up.await(6, TimeUnit.SECONDS)) throw Trouble(SLOW)
            val id = o.optString("id")
            if (what == "logo") out.putByteArray(PICTURE, logo(id)) else out.putString(JSON, when (what) {
                "front" -> JSONObject().put("front", onMain { front != null })
                "groups" -> onLists { it.groups(lang) }
                "channels" -> channels(o.optString("in"), Lists.words(o.optString("q")), o.optInt("from"), lang)
                "programmes" -> JSONObject().put("programmes", JSONArray(onLists { it.programmes(id) }.map { Lists.json(it) }))
                "now" -> now(lang)
                "play" -> play(id, onLists { it.inward(o.optString("in")) }, Lists.words(o.optString("q")))
                "do" -> act(o.optString("what"))
                "fav" -> favourite(id, o.optBoolean("on"))
                "enter" -> JSONObject().put("done", enter())
                "language" -> JSONObject().put("done", speak(o.optString("language")))
                else -> throw Trouble(NOT_NOW)
            }.toString())
        } catch (e: Throwable) {                   // whatever a newer kashi-live brings: an answer, and the TV goes on
            if (e !is Trouble) Log.w("Kashi", "live: $what", e)
            val words = (e as? Trouble)?.words ?: NOT_NOW
            out.putString(JSON, JSONObject().put("error", words.said(lang)).put(TWIN, words.said(if (lang == Words.EN) Words.FA else Words.EN)).toString())
        }
        return out
    }

    private fun channels(scope: String, words: String, from: Int, lang: String): JSONObject {
        val ids = ids(scope, fresh = from == 0)
        val (favourites, seen) = onMain { library().let { it.favorites.toSet() to lately(it) } }
        return onLists { l -> l.inward(scope).let { l.prefer(it, words, seen, fresh = from == 0); l.channels(it, words, ids, from, favourites, lang) } }
    }

    /** As many of the last seen ones as the TV looks at, if it is to remember any. */
    private fun lately(l: Library): List<String> = if (l.remember) l.recent.take(32) else emptyList()

    /** The favourites and the last seen ones as the phone's list has them: watching a channel puts it first, and the list is not to turn under the finger. */
    private val kept = ConcurrentHashMap<String, List<String>>()
    private fun ids(scope: String, fresh: Boolean): List<String>? {
        if (scope != "favorites" && scope != "recent") return null
        if (!fresh) kept[scope]?.let { return it }
        return onMain { library().run { if (scope == "favorites") members(0) else recent.toList() } }.also { kept[scope] = it }
    }

    /** The TV's own while it is there: it holds the favourites in memory and writes them whole. */
    private fun library(): Library = tv?.let { Inside.library[it] } ?: Library(app)

    private fun now(lang: String): JSONObject {
        class On(val open: Boolean, val state: String, val channel: Channel?, val favourite: Boolean, val sources: Int, val source: Int, val said: String)
        val on = onMain {
            val a = tv; val screen = a?.let { Inside.player[it] }; val c = screen?.let { Inside.channel[it] }
            if (screen == null || c == null) On(front != null, if (a != null && Inside.pendingPlay[a]) "loading" else "stopped", null, false, 0, 0, "")
            else Inside.sources[screen].let { all -> On(front != null, state((engine as? Playback)?.let { e -> Inside.session[e].controller.playbackState?.state }), c, c.id in library().favorites, all.size, all.indexOf(engine?.activeSource) + 1, said) }
        }
        return JSONObject().put("open", on.open).put("state", on.state).put("said", on.said)
            .put("channel", on.channel?.let { c -> onLists { Lists.json(c, on.favourite, it.programmes(c.id), lang = lang) } } ?: JSONObject.NULL)
            .put("sources", on.sources).put("source", on.source).put("recording", RecordService.running != null)
    }

    internal fun state(playback: Int?) = when (playback) {
        PlaybackState.STATE_PLAYING -> "playing"
        PlaybackState.STATE_PAUSED -> "paused"
        PlaybackState.STATE_ERROR -> "stopped"
        else -> "loading"
    }

    // ---- a channel, by its place in the TV's own list

    /** A list of the TV's and the place in it. */
    private class Place(val scope: String, val words: String, val ids: List<String>?, val at: Int, val hits: Lists.Hits?, val first: List<String>)
    private val asked = AtomicInteger()

    private fun play(id: String, scope: String, words: String): JSONObject {
        val end = SystemClock.uptimeMillis() + 18_000
        val mine = asked.incrementAndGet()
        // from a list that has it no more, or from none: the whole list is around it then
        val place = place(id, scope, words) ?: place(id, if (Lists.isMine(id)) Lists.MINE else "", "") ?: throw Trouble(GONE)
        val a = shown(end)
        if (place.first.isNotEmpty()) opened(a, end) { mine == asked.get() }
        onMain { if (mine == asked.get()) choose(a, place) }
        settle(a, end)
        if (mine == asked.get() && onMain { Inside.player[a]?.let { Inside.channel[it] }?.id } != id) throw Trouble(Words("این شبکه باز نشد", "This channel did not open"))
        return done()
    }

    private fun place(id: String, scope: String, words: String): Place? {
        val seen = onMain { lately(library()) }
        fun find(ids: List<String>?) = onLists { l ->
            val first = l.prefer(scope, words, seen, fresh = false)
            l.place(id, scope, words, ids)?.let { Place(scope, words, ids, it, l.hits(scope, words), first) }
        }
        val ids = ids(scope, fresh = false)
        return find(ids) ?: if (ids == null) null else find(ids(scope, fresh = true))
    }

    /** As MainActivity.activate does it, once its list is that list. */
    private fun choose(a: MainActivity, p: Place) {
        val newer = Inside.mirrorPending[a]                       // the place is one in that file's list
        val same = !newer && Inside.player[a] != null && Inside.fromGuide[a] == null && Inside.filter[a] == p.scope && wordsOn(a) == p.words && Inside.ids[a] == p.ids &&
            Inside.database[a]?.let { Inside.first[it] }.orEmpty() == p.first
        if (same) clear(a) else {
            bare(a)
            if (newer) { Inside.resultPending[a] = false; Inside.adoptMirror(a) }
            val home = Inside.home[a]
            home.doneEditing()
            Inside.group[a] = 0; Inside.filter[a] = p.scope
            // it looks for them in a moment, by itself; what is asked for below comes in its place
            if (wordsOn(a) != p.words) { home.input.setText(p.words); home.input.setSelection(home.input.length()) }
            Inside.ids[a] = p.ids
            Inside.rows[a] = emptyList()                          // the page of the list it had: the place is one in this list
        }
        Inside.worker[a].execute { Inside.database[a]?.prefer(p.first) }
        p.hits?.let { h -> Inside.worker[a].execute { Inside.liveHits[a] = h.all; Inside.liveKey[a] = h.words to h.scope } }
        Inside.request(a, p.at / Inside.perPage, p.at % Inside.perPage, null, false)
    }

    /** Its catalogue is there, the newer one if there is one: one that is opened after [choose] would know nothing of what stands first. */
    private fun opened(a: MainActivity, end: Long, still: () -> Boolean) {
        onMain { if (still() && Inside.mirrorPending[a]) { bare(a); Inside.resultPending[a] = false; Inside.adoptMirror(a) } }
        while (onMain { Inside.resultPending[a] }) {
            if (SystemClock.uptimeMillis() > end) throw Trouble(SLOW)
            Thread.sleep(50)
        }
    }

    /** Until the channel that was asked for is on, or is not to be. */
    private fun settle(a: MainActivity, end: Long) {
        while (onMain { Inside.pendingPlay[a] }) {
            if (SystemClock.uptimeMillis() > end) throw Trouble(SLOW)
            Thread.sleep(50)
        }
    }

    /** Kashi has just opened it, or it was in front. */
    private fun shown(end: Long): MainActivity {
        while (true) {
            onMain { (front as? RecordingsActivity)?.finish(); tv?.takeIf { it === front } }?.let { return it }
            if (SystemClock.uptimeMillis() > end - 5_000) throw Trouble(Words("کاشی لایو روی تلویزیون باز نشد", "Kashi Live did not open on the TV"))
            Thread.sleep(80)
        }
    }

    private val turning = Any()

    private fun act(what: String): JSONObject {
        val end = SystemClock.uptimeMillis() + 18_000
        when (what) {
            // one after the other: a second press goes on from where the first one led
            "next", "prev" -> synchronized(turning) {
                val a = onMain { watching() }
                settle(a, end)
                val more = onMain {
                    clear(a); press(a, if (what == "next") KeyEvent.KEYCODE_CHANNEL_UP else KeyEvent.KEYCODE_CHANNEL_DOWN)
                    Inside.pendingPlay[a]
                }
                if (!more) throw Trouble(Words("شبکه‌ی دیگری در این فهرست نیست", "There is no other channel in this list"))
                settle(a, end)
            }
            "last" -> {
                // after a new start: by what it has seen, the one that is on aside
                val (id, seen) = onMain {
                    val now = tv?.let { Inside.player[it] }?.let { Inside.channel[it] }?.id
                    val back = if (now == null) on else before
                    (back?.id ?: library().recent.firstOrNull { it != now }) to back
                }
                return play(id ?: throw Trouble(Words("هنوز شبکه‌ای عوض نشده", "The channel has not been changed yet")), seen?.scope ?: "", seen?.words ?: "")
            }
            "toggle" -> onMain { watching(); engine?.toggle() ?: throw Trouble(NOTHING_ON) }
            "source" -> onMain {
                val a = watching(); clear(a)
                val screen = Inside.player[a]!!; val all = Inside.sources[screen]
                if (all.size < 2) throw Trouble(Words("این شبکه منبع دیگری ندارد", "This channel has no other source"))
                Inside.tune(screen, (all.indexOf(engine?.activeSource) + 1) % all.size)
            }
            "record" -> onMain { val a = watching(); clear(a); press(a, KeyEvent.KEYCODE_MEDIA_RECORD) }
            "stop" -> onMain { tv?.let { a -> closeQuestions(); back(a) { Inside.player[a] != null || Inside.pendingPlay[a] } } }
            "recordings" -> if (onMain { front !is RecordingsActivity }) shown(end).let { a -> onMain { bare(a); Inside.home[a].recordings?.invoke() ?: throw Trouble(NOT_NOW) } }
            "guide" -> shown(end).let { a -> onMain { bare(a); press(a, KeyEvent.KEYCODE_GUIDE) } }
            "settings" -> shown(end).let { a -> onMain { bare(a); Inside.home[a].onSettings() } }
            else -> throw Trouble(NOT_NOW)
        }
        return done()
    }

    private fun watching(): MainActivity = tv?.takeIf { it === front && (Inside.player[it] != null || Inside.pendingPlay[it]) } ?: throw Trouble(NOTHING_ON)

    private fun press(a: Activity, key: Int) { for (x in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) a.dispatchKeyEvent(KeyEvent(x, key)) }

    // ---- what lies over the picture, or over the list, is closed as the remote's Back closes it

    /** Nothing but the list. One Back more would close the app. */
    private fun bare(a: MainActivity) { closeQuestions(); back(a) { over(a) } }

    private fun over(a: MainActivity) = Inside.run { player[a] != null || pendingPlay[a] || keyboard[a] != null || panel[a] != null || files[a] != null || sheet[a] != null || quick[a] != null }

    /** Nothing but the picture: with one of these over it, it takes no keys. */
    private fun clear(a: MainActivity) {
        closeQuestions(); back(a) { Inside.sheet[a] != null || Inside.quick[a] != null }
        Inside.player[a]?.let { if (Inside.checking[it]) it.back() }
    }

    @Suppress("DEPRECATION")
    private fun back(a: MainActivity, more: () -> Boolean) {
        repeat(20) { if (!more()) return; a.onBackPressed() }
        throw Trouble(NOT_NOW)
    }

    /** Its question about recording, and the like: windows of their own, that nothing but Back leads out of. */
    private fun closeQuestions() {
        for (v in windows()) if ((v.layoutParams as? WindowManager.LayoutParams)?.type == WindowManager.LayoutParams.TYPE_APPLICATION)
            for (x in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) v.dispatchKeyEvent(KeyEvent(x, KeyEvent.KEYCODE_BACK))
    }

    @Suppress("UNCHECKED_CAST")
    private fun windows(): List<View> = if (Build.VERSION.SDK_INT >= 29) WindowInspector.getGlobalWindowViews() else runCatching {
        val all = Class.forName("android.view.WindowManagerGlobal")
        all.getDeclaredField("mViews").also { it.isAccessible = true }.get(all.getMethod("getInstance").invoke(null)) as List<View>
    }.getOrDefault(emptyList()).toList()

    // ---- the rest

    /**
     * The TV's language was changed: what kashi-live's own settings do then (LiveLanguage.choose). A screen of it that rests behind
     * another one is closed, and comes up in the new language the next time. False: there is no such language.
     */
    private fun speak(language: String): Boolean {
        if (language !in Words.ALL) return false
        onMain {
            val settings = app.getSharedPreferences(LANGUAGE_FILE, Context.MODE_PRIVATE)
            if (settings.getString(LANGUAGE, Words.FA) == language) return@onMain
            settings.edit().putString(LANGUAGE, language).commit()
            LiveLanguage.load(app)
            RecordService.updateLanguage?.invoke()
            for (a in screens.toList()) if (a === front) a.recreate() else a.finish()
        }
        return true
    }

    private fun favourite(id: String, on: Boolean): JSONObject {
        val c = onLists { it.channel(id) } ?: throw Trouble(GONE)
        onMain { val l = library(); if ((id in l.favorites) != on) { l.toggle(c); tv?.let { star(it, id, on) } } }
        return done()
    }

    /** What is on the TV now tells it, too: the star beside the picture, or the list. */
    private fun star(a: MainActivity, id: String, on: Boolean) {
        val screen = Inside.player[a]
        if (screen != null) { if (Inside.channel[screen]?.id == id) Inside.markFavorite(screen, on) }
        else if (!over(a) && !Inside.resultPending[a]) Inside.request(a, Inside.page[a], null, null, false)
    }

    /** The end of the writing, as its own keyboard's «دیدن نتایج». False: nobody writes there, and the key is a key. */
    private fun enter(): Boolean {
        fun here() = tv?.takeIf { it === front && it.hasWindowFocus() }
        // what was written a moment ago is still being looked for: there is no first result yet
        val end = SystemClock.uptimeMillis() + 2_500
        while (onMain { here()?.let { Inside.resultPending[it] && Inside.panel[it] == null } == true } && SystemClock.uptimeMillis() < end) Thread.sleep(50)
        return onMain {
            val a = here() ?: return@onMain false
            val field = a.currentFocus as? EditText; val keys = Inside.keyboard[a]; val panel = Inside.panel[a]
            when {
                keys != null -> if (field != null) field.onEditorAction(EditorInfo.IME_ACTION_SEARCH) else keys.key(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_SEARCH))
                field == null -> return@onMain false
                // these two have looked by themselves, and their own field takes the key for the keyboard
                panel is TimelinePanel -> panel.returnToSearch(true)
                panel is CountryPanel -> panel.focusResults()
                else -> field.onEditorAction(EditorInfo.IME_ACTION_SEARCH)
            }
            true
        }
    }

    /** Each thread has a store of its own (LogoCache is for one); they and their list of addresses go when nobody looks. */
    private val painters = ThreadPoolExecutor(3, 3, 30, TimeUnit.SECONDS, LinkedBlockingQueue()).apply { allowCoreThreadTimeOut(true) }
    private val store = ThreadLocal<LogoCache>()

    private fun logo(id: String): ByteArray? {
        if (!Library(app).logos) return null       // «لوگوها» is off in its settings
        val task = painters.submit(Callable {
            (store.get() ?: LogoCache(app).also { store.set(it) }).load(id)?.let { b -> ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
        })
        // one that takes longer goes on, and is there the next time; one not begun is let go
        return try { task.get(4_500, TimeUnit.MILLISECONDS) } catch (e: TimeoutException) { task.cancel(false); null }
    }

    private fun done() = JSONObject().put("ok", true)

    // ---- each on its thread, and never waited for without an end

    private val desk = Executors.newSingleThreadExecutor()
    private val lists by lazy { Lists(app) }
    private fun <T> onLists(what: (Lists) -> T): T = FutureTask(Callable { what(lists) }).let { desk.execute(it); within(it, 8_000) }
    private fun <T> onMain(what: () -> T): T = FutureTask(Callable { what() }).let { main.post(it); within(it, 5_000) }

    private fun <T> within(task: FutureTask<T>, ms: Long): T = try { task.get(ms, TimeUnit.MILLISECONDS) }
        catch (e: ExecutionException) { throw e.cause ?: e }
        catch (e: TimeoutException) { task.cancel(false); throw Trouble(SLOW) }

    /** Where kashi-live keeps the language it was given; InsideTest looks that it still does. */
    internal const val LANGUAGE_FILE = "kashi-live-ui"
    internal const val LANGUAGE = "language"

    private val SLOW = Words("کاشی لایو الان جواب نمی‌دهد. کمی بعد دوباره بزن.", "Kashi Live isn’t answering right now. Try again in a moment.")
    private val NOT_NOW = Words("کاشی لایو این کار را الان نمی‌کند", "Kashi Live can’t do that right now")
    private val NOTHING_ON = Words("شبکه‌ای روی تلویزیون روشن نیست", "No channel is on")
    private val GONE = Words("این شبکه دیگر در فهرست نیست", "This channel is no longer in the list")
}
