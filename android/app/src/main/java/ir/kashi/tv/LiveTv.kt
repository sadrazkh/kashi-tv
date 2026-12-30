package ir.kashi.tv

import android.app.ActivityManager
import android.content.Context
import android.os.Bundle
import android.os.RemoteException
import android.util.Log
import ir.kashi.live.Phone
import org.json.JSONObject
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.concurrent.thread

/**
 * The live TV for the phones. It is in a process of its own, where [Phone] answers. Asked through an unstable client:
 * with the usual one Android takes this process down, too (the home screen, the VPN and the phones' line), when that
 * one dies over a call. [open] brings it to the front, or says what is in the way.
 */
class LiveTv(private val ctx: Context, private val open: () -> String?) : Live {
    // one that hangs holds no more threads than these, and the pictures leave the rest their own
    private val lines = Semaphore(8)
    private val pictures = Semaphore(6)

    override fun groups() = ask("groups")
    override fun channels(scope: String, q: String, from: Int) = ask("channels", JSONObject().put("in", scope).put("q", q).put("from", from))
    override fun programmes(id: String) = ask("programmes", JSONObject().put("id", id))
    override fun logo(id: String): ByteArray? = call("logo", JSONObject().put("id", id), 5, pictures)?.getByteArray(Phone.PICTURE)

    /** The phone asks every few seconds: that is no reason to start it. */
    override fun now(): JSONObject = if (runs()) ask("now", seconds = 5, again = false)
        else JSONObject().put("open", false).put("state", "stopped").put("channel", JSONObject.NULL)

    override fun play(id: String, scope: String, q: String): String? = opened() ?: error(ask("play", JSONObject().put("id", id).put("in", scope).put("q", q), 20))

    override fun act(what: String): String? {
        if (what in OPENING) opened()?.let { return it }
        else if (!runs()) return if (what == "stop") null else tx("شبکه‌ای روی تلویزیون روشن نیست", "No channel is on")
        return error(ask("do", JSONObject().put("what", what), 20))
    }

    override fun favourite(id: String, on: Boolean): String? = error(ask("fav", JSONObject().put("id", id).put("on", on)))

    /** The end of the writing in it. False: it is not in front, or nobody writes there. */
    fun enter(): Boolean = runs() && ask("enter", seconds = 5, again = false).optBoolean("done")

    /** Kashi's own language for its screens on the TV. False: it could not be told. */
    fun speak(language: String): Boolean = ask("language", JSONObject().put("language", language)).optBoolean("done")

    private fun opened(): String? = if (runs() && ask("front", seconds = 5, again = false).optBoolean("front")) null else open()

    private fun runs() = ctx.getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty().any { it.processName == "${ctx.packageName}:live" }

    /** It says its twin with it ([Phone.TWIN]), for one who keeps it. */
    private fun error(o: JSONObject): String? = o.optString("error").ifEmpty { null }?.also { said ->
        val twin = o.optString(Phone.TWIN).ifEmpty { return@also }
        if (Tongue.english) Tongue.hears(twin, said) else Tongue.hears(said, twin)
    }

    private fun ask(what: String, o: JSONObject = JSONObject(), seconds: Long = 10, again: Boolean = true): JSONObject =
        call(what, o, seconds, lines, again)?.getString(Phone.JSON)?.let { JSONObject(it) } ?: JSONObject().put("error", tx("کاشی لایو الان جواب نمی‌دهد. کمی بعد دوباره بزن.", "Kashi Live isn’t answering right now. Try again in a moment."))

    /** Null: no answer in that time. [again]: once more where the process went down over it, which starts it anew. */
    private fun call(what: String, o: JSONObject, seconds: Long, lines: Semaphore, again: Boolean = true): Bundle? {
        if (!lines.tryAcquire(3, TimeUnit.SECONDS)) return null
        o.put("lang", Tongue.now ?: Tongue.tv.value)                // it answers in the language it is asked in
        val task = FutureTask(Callable { try { once(what, o) ?: if (again) once(what, o) else null } finally { lines.release() } })
        thread(name = "live") { task.run() }
        return try { task.get(seconds, TimeUnit.SECONDS) }
            catch (e: TimeoutException) { null }
            catch (e: ExecutionException) { Log.w("Kashi", "live: $what", e.cause); null }
    }

    private fun once(what: String, o: JSONObject): Bundle? = try {
        ctx.contentResolver.acquireUnstableContentProviderClient("${ctx.packageName}.live")?.use { it.call(what, o.toString(), null) }
    } catch (e: RemoteException) { null }

    private companion object {
        /** These bring it to the front first; the others are for what is on there. */
        val OPENING = setOf("last", "recordings", "guide", "settings")
    }
}
