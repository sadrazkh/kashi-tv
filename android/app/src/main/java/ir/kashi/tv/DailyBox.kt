package ir.kashi.tv

import android.content.Context
import android.content.SharedPreferences
import android.media.AudioManager
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import java.io.File
import kotlin.concurrent.thread
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject

/** Brings on the TV what has its hour (Daily), and keeps after how many idle minutes the family's photos come. */
class DailyBox(private val ctx: Context, private val parts: Kashi.Parts, private val prefs: SharedPreferences, boot: String) : Programs {
    private val power = ctx.getSystemService(PowerManager::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private val alone = Alone()
    private val list = Daily(prefs.getString("daily", null)) { prefs.edit().putString("daily", it).apply() }
    private val last = Last(prefs.getString("wasOn", null), { prefs.edit().putString("wasOn", it).commit() }, boot)
    /** After a start it asks about what was on before it. */
    private var again: Boolean
        get() = prefs.getBoolean("again", true)
        set(v) { prefs.edit().putBoolean("again", v).apply() }
    /** 0: never. */
    val after = MutableStateFlow(prefs.getInt("restAfter", 0))
    private var tried = 0L
    private var asked = 0L
    /** What was on Kashi's own screen when it asked. */
    @Volatile private var under: Any? = null
    /** The one that found no way onto the TV the last time, and whether something played then. */
    private var failed: Pair<String, Boolean>? = null

    override val n: Long get() = list.n * 200 + after.value * 2 + if (again) 1 else 0

    override fun all(): JSONObject {
        val (day, minute) = parts.box.clock(); val ms = parts.clock.ms()
        // the number before the list: a phone that comes between them is refused once too often, and overwrites nothing
        return JSONObject().put("now", ms).put("n", list.edits).put("programs", list.json(day, minute, ms)).put("rest", JSONObject().put("after", after.value).put("photos", parts.photos.list().size)).put("again", again)
    }

    override val edits: Long get() = list.edits

    override fun put(a: JSONArray?, of: Long?): Boolean = parts.box.clock().let { (day, minute) -> list.put(a, day, minute, parts.clock.ms(), of) }

    override fun rest(after: Int): Boolean {
        if (after !in 0..60) return false
        prefs.edit().putInt("restAfter", after).apply(); this.after.value = after
        return true
    }

    override fun again(on: Boolean) { again = on; if (!on) last.done() }

    override fun somebody() { alone.somebody(); chain.somebody() }

    /** One part after another comes by itself. Beside [alone]: whoever watches a series is not taken for nobody when a programme has its hour. */
    private val chain = Alone()
    fun wentOn() = chain.wentOn(SystemClock.elapsedRealtime(), volume())

    override fun has(id: String) = list.find(id) != null

    override fun now(id: String): String? {
        val p = list.find(id) ?: return tx("این برنامه دیگر نیست", "This one is no longer there")
        val asks = Kashi.asks.value
        val why = Asker.of(Asker.FAMILY) { open(p) }
        went(p, if (why == null) Daily.PLAYED else Daily.FAILED, why)
        if (why == null && asks != null) { gone(); Kashi.asks.compareAndSet(asks, null) }
        return why?.toString()
    }

    /** Called every few seconds. What the family says to the one before the TV goes before it. */
    @Synchronized fun look() {
        if (parts.clock.ms() < BuildConfig.BUILT_AT) return
        if (turns++ % 3 == 0) parts.box.what().let { last.look(parts.clock.ms(), it.takeIf { power.isInteractive }) }
        val p = parts.box.clock().let { (day, minute) -> list.due(day, minute, parts.clock.ms()) }
        val t = SystemClock.elapsedRealtime()
        if (!power.isInteractive) sleeps = true else if (sleeps) { sleeps = false; woke = t }
        val a = Kashi.asks.value
        if (a != null) {
            // left behind by somebody, taken off by a phone, or under a message until its time was over
            if (HomeActivity.live == null && t - asked > 90_000 || a.step == Asking.Step.ASKS && !a.again && (p == null || !has(a.p.id))) end(a, Daily.STAYED)
            return
        }
        if (listOf(alone, chain).any { it.asks(t, volume(), HomeActivity.touched) { power.isInteractive && parts.box.busy() } }) return still(p)
        if (p == null) return asWas(t)
        // whoever turned it on after that hour does not want it off, and one that sleeps already needs nothing
        if (p.kind == Daily.SLEEP) {
            val since = parts.box.clock().let { (day, minute) -> list.since(p.id, day, minute) } ?: 0
            if (!power.isInteractive) return went(p, Daily.ASLEEP)
            if (t - woke < (since + 1) * 60_000) {
                if (woke == 0L) last.done()                // but it was the power that came: what was on before is not wanted any more either
                return went(p, Daily.OFF)
            }
            // nobody has answered a message for all that time: it stays, and is there when the TV is on again
            if (since >= 25 && HomeActivity.live != null && (Kashi.message.value != null || Kashi.calling.value != null)) return Tongue.both { parts.care.power(on = false) }.let { went(p, if (it == null) Daily.PLAYED else Daily.FAILED, it) }
        }
        val inTheWay = when {
            !power.isInteractive -> Daily.ASLEEP to null
            HomeActivity.live != null && (Kashi.message.value != null || Kashi.calling.value != null || parts.pairing.code.value != null || parts.wifi.hotspot.open.value) -> Daily.STAYED to null
            p.kind in Daily.ONLINE && !AndroidBox.hasNetwork(ctx) -> Daily.FAILED to Words("تلویزیون اینترنت نداشت.", "The TV had no internet.")
            else -> null
        }
        if (inTheWay != null) return list.holds(p.id, inTheWay.first, inTheWay.second)
        if (t - tried < 20_000) return
        tried = t
        if (p.kind == Daily.LIVE && parts.box.isOn(p.value)) return went(p, Daily.PLAYED)
        val over = parts.box.covered()
        // where the box brought Kashi's screen too late, what played before has only stopped for it
        val a2 = Asking(p, over, plays = failed?.takeIf { it.first == p.id }?.second ?: (parts.box.busy() && !alone.unseen))
        list.holds(p.id, Daily.STAYED)
        asked = t; under = parts.cinema.player.show.value; Kashi.asks.value = a2
        val no = Tongue.both { parts.box.toFront() }
        failed = if (no == null) null else p.id to a2.plays
        no?.let { Kashi.asks.compareAndSet(a2, null); list.holds(p.id, Daily.FAILED, it) }
    }

    /** Once after a start, over nothing but the tiles: what was on before it. After a short time without power it goes on by itself. */
    private fun asWas(t: Long) {
        val (what, gone) = last.asks(parts.clock.ms()) ?: return
        if (!again || Kashi.used || t > 15 * 60_000) return last.done()
        val ready = when (what.kind) {
            Last.FILE -> File(what.value).isFile                                                // a flash takes its time
            Daily.FILM -> if (Archive.has(what.value)) parts.cinema.archive.part(what.value) != null && (parts.cinema.here(what.value) != null || AndroidBox.hasNetwork(ctx)) else parts.cinema.films.run { find(what.value)?.let(::file) }?.isFile == true
            else -> AndroidBox.hasNetwork(ctx) && (!parts.vpnWanted || parts.box.vpnUp(0) || t > 3 * 60_000)
        }
        val free = Kashi.message.value == null && Kashi.calling.value == null && parts.pairing.code.value == null && !parts.wifi.hotspot.open.value && !Kashi.slides.value &&
            !Kashi.allApps.value && !Kashi.leaving.value && parts.cinema.screen.value == null && parts.cinema.picture.value == null
        if (!ready || !free || !power.isInteractive || !parts.box.stays() || parts.box.busy()) return
        val asks = gone > Last.SHORT || last.again; last.done(if (asks) 0 else parts.clock.ms()); asked = t; under = parts.cinema.player.show.value
        Kashi.asks.value = Asking(Daily.Program("", 0, emptySet(), what.kind, what.value, what.label, true, 0), over = false, plays = asks, again = true)
    }

    private var turns = 0
    /** When somebody turned the TV on last, as far as this looked; 0: with the box itself. */
    @Volatile private var woke = 0L
    @Volatile private var sleeps = false

    /** The picture went or came. Many boxes sleep right after that, and nothing here looks again before they wake. */
    fun screen(on: Boolean) { if (on) { sleeps = false; woke = SystemClock.elapsedRealtime() } else { sleeps = true; last.off() } }

    /** On for hours, with nobody seen: it asks, and without an answer it ends. */
    private fun still(next: Daily.Program?) {
        if (next != null) return                    // what comes now takes its place anyway
        val a = Asking(Daily.Program("", 0, emptySet(), "", "", "", true, 0), over = parts.box.covered(), plays = true, step = Asking.Step.STILL)
        asked = SystemClock.elapsedRealtime(); Kashi.asks.value = a
        if (parts.box.toFront() != null) Kashi.asks.compareAndSet(a, null)
    }

    /** Nobody is there: what was on is left behind Kashi's own screen, where it does not play. */
    fun over(a: Asking) { if (Kashi.asks.compareAndSet(a, null)) Kashi.onMain { parts.cinema.player.close(); Kashi.slides.value = false } }

    private fun volume() = audio.getStreamVolume(AudioManager.STREAM_MUSIC)

    /** «پخش کن», or, [byItself], nobody said a word and nothing played. */
    fun yes(a: Asking, byItself: Boolean = false) {
        if (!power.isInteractive) return end(a, Daily.ASLEEP)
        // while it counted somebody has found something else: that stays
        if (byItself && (HomeActivity.live == null || parts.cinema.player.show.value !== under)) return end(a, Daily.STAYED, back = false)
        val opens = a.copy(step = Asking.Step.OPENS)
        if (a.step != Asking.Step.ASKS || !Kashi.asks.compareAndSet(a, opens)) return
        thread(name = "daily") {
            val why = runCatching { if (a.again) open(a.p, waits = true) else Asker.of(Asker.FAMILY) { open(a.p, waits = true) } }.getOrElse { Log.w("Kashi", "daily", it); Words("باز نشد.", "It did not open.") }
            went(a.p, if (why == null) Daily.PLAYED else Daily.FAILED, why)
            if (why == null) gone()
            if (why == null && byItself && a.p.kind != Daily.SLEEP) alone.began(SystemClock.elapsedRealtime(), volume())
            Kashi.asks.compareAndSet(opens, if (why == null) null else a.copy(step = Asking.Step.FAILED, why = "$why"))
        }
    }

    /** It leaves the TV, and [how] is what is said of it. [back]: to what it came over. */
    fun end(a: Asking, how: String, back: Boolean = true) {
        if (a.step == Asking.Step.OPENS && HomeActivity.live != null || !Kashi.asks.compareAndSet(a, null)) return
        if (a.step == Asking.Step.ASKS) went(a.p, how)
        if (back && a.over) Kashi.onMain { if (Kashi.message.value == null && Kashi.calling.value == null && !Kashi.slides.value) HomeActivity.live?.moveTaskToBack(true) }
    }

    /** The other app has the screen: until then the tiles would show for a moment. */
    private fun gone() { repeat(25) { if (HomeActivity.live == null || Kashi.slides.value || parts.cinema.player.show.value != null) return; Thread.sleep(200) } }

    private fun went(p: Daily.Program, how: String, why: Words? = null) = if (p.id.isEmpty()) Unit else parts.box.clock().let { (day, minute) -> list.went(p.id, how, why, day, minute, parts.clock.ms()) }

    /** A message or a reminder that came on the TV meanwhile is not covered: it goes on after «دیدم». Null: the way is free. */
    private fun free(): Words? {
        for (i in 1..600) { if (HomeActivity.live == null || Kashi.message.value == null && Kashi.calling.value == null) break; if (i == 600) return Words("یک پیام روی تلویزیون بود.", "A message was on the TV."); Thread.sleep(1_000) }
        return if (power.isInteractive) null else Words("تلویزیون خاموش شد.", "The TV was switched off.")
    }

    /** Up to a minute, and longer where it [waits] for a message to be seen. Null: it is on. */
    private fun open(p: Daily.Program, waits: Boolean = false): Words? {
        // where the family wants it, the VPN is there first: a moment after a start it is still on its way
        if (p.kind in Daily.ONLINE && parts.vpnWanted) parts.box.vpnUp(15)
        if (waits) free()?.let { return it }
        return if (p.kind == Daily.TUBE) newest(p.value, waits) else Tongue.both { when (p.kind) {
            Daily.LIVE -> parts.box.live.play(p.value, "", "")
            Daily.VIDEO -> parts.box.youtube.play(p.value)
            Daily.FILM -> parts.cinema.play(p.value, "", "", "", start = false)
            Daily.LINK -> parts.box.openLink(p.value)
            Last.FILE -> parts.cinema.playFile(File(p.value))
            Daily.APP -> parts.box.openApp(p.value)
            Daily.SLEEP -> parts.care.power(on = false)
            else -> parts.box.showPhotos()
        } }
    }

    private fun newest(channel: String, waits: Boolean): Words? {
        var video = ""
        val no = Tongue.both { parts.box.youtube.channel(channel).run { video = optJSONArray("videos")?.optJSONObject(0)?.optString("id").orEmpty(); optString("error").ifEmpty { null } } }
        if (waits) free()?.let { return it }
        return if (video.isNotEmpty()) Tongue.both { parts.box.youtube.play(video) } else no ?: Words("این کانال هنوز ویدیویی ندارد.", "This channel has no video yet.")
    }
}
