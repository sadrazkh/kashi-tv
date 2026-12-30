package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom

/**
 * «به من زنگ بزن»: somebody before the TV wants to be called, and one of the family answers on their phone (docs/api.md). It lies here until
 * then, for the phones that get no news too: they see it once Kashi is opened. [now]: Kashi's clock, not to be
 * believed before [sane].
 */
class Calls(stored: String?, private val save: (String) -> Unit, private val sane: Long = 0, private val now: () -> Long) {
    /** [to]: the one phone it is for; empty: any of them. [by]: who answered, [done]: when, 0 while nobody did. */
    data class Call(val id: String, val to: String, val at: Long, val by: String = "", val done: Long = 0) {
        fun isFor(phone: String) = to.isEmpty() || to == phone
        fun json(): JSONObject = JSONObject().put("id", id).put("at", at).put("mine", to.isNotEmpty()).put("by", by).put("done", done)
    }

    private var list: List<Call> = runCatching {
        val a = JSONArray(stored ?: "[]")
        (0 until a.length()).map { a.getJSONObject(it) }.map { Call(it.getString("id"), it.getString("to"), it.getLong("at"), it.getString("by"), it.getLong("done")) }
    }.getOrDefault(emptyList())

    /** Asked for once more it is a new one: a phone that put the first aside sees it again. */
    @Synchronized fun ask(to: String): Call {
        val c = Call(ByteArray(6).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }, to, now())
        put(list.filterNot { it.done == 0L && it.to == to } + c)
        return c
    }

    /** The last one that this phone may answer, and nobody has. After a day it is no news any more. */
    @Synchronized fun open(phone: String): Call? = counted().lastOrNull { it.done == 0L && it.isFor(phone) && now() - it.at < DAY }
    /** When it was last asked for; 0: not in the last [within] ms. */
    @Synchronized fun lately(within: Long): Long = counted().lastOrNull()?.at?.takeIf { now() - it in 0..within } ?: 0

    /** After a power cut the box may wake years ago: what was asked for then counts from the moment the clock is right. */
    private fun counted(): List<Call> {
        val t = now()
        if (t >= sane && list.any { it.done == 0L && it.at < sane }) put(list.map { if (it.done == 0L && it.at < sane) it.copy(at = t) else it })
        return list
    }

    /** Who answered it, and whether that was this one just now. */
    class Answer(val call: Call, val first: Boolean)
    /** Null: there is no such one for this phone. */
    @Synchronized fun answer(id: String, phone: String, name: String): Answer? {
        val c = list.firstOrNull { it.id == id && it.isFor(phone) } ?: return null
        if (c.done > 0) return Answer(c, first = false)
        val mine = c.copy(by = name, done = maxOf(1, now()))
        put(list.map { if (it.id == id) mine else it })
        return Answer(mine, first = true)
    }

    /** For one phone, the newest first. */
    @Synchronized fun json(phone: String): JSONArray = JSONArray(counted().filter { it.isFor(phone) }.reversed().map { it.json() })

    private fun put(all: List<Call>) {
        list = all.takeLast(MAX)
        save(JSONArray(list.map { JSONObject().put("id", it.id).put("to", it.to).put("at", it.at).put("by", it.by).put("done", it.done) }).toString())
    }

    private companion object { const val MAX = 20; const val DAY = 86_400_000L }
}

/** What the TV shows of it. [to]: the phone it is for, and [name] whose that is; empty: all of them. [over]: it came over another app, which is gone back to. */
data class Calling(val to: String, val name: String, val over: Boolean = false, val step: Step = Step.ASKS, val told: List<String> = emptyList()) {
    /** ASKS: whether they are to be told. TOLD: these phones were reached, or none. ANSWERED: one of them, in [told], calls now. */
    enum class Step { ASKS, SENDS, TOLD, ANSWERED }
}
