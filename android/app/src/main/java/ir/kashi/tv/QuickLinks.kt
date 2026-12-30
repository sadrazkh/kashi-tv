package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom

/** One thing a one-tap link does. */
data class Step(val kind: String, val value: String) {
    companion object {
        const val VPN = "vpn"; const val APP = "app"; const val LINK = "link"; const val PHOTOS = "photos"; const val MESSAGE = "message"
        const val MAX = 3

        /** Null when any of them is not one. */
        fun parse(a: JSONArray?): List<Step>? {
            if (a == null || a.length() !in 1..MAX) return null
            return (0 until a.length()).map { i ->
                val o = a.optJSONObject(i) ?: return null
                val s = Step(o.optString("kind"), o.optString("value").trim().take(2048))
                val good = when (s.kind) {
                    VPN, PHOTOS -> true
                    APP, MESSAGE -> s.value.isNotEmpty()
                    LINK -> Links.allowed(s.value)
                    else -> false
                }
                if (!good) return null
                s
            }
        }
    }
}

/**
 * Links that do one thing on the TV with one tap, for somebody whose phone need not be paired. A
 * link's code opens nothing but its own steps, set when it was made, and ends by itself.
 */
class QuickLinks(stored: String?, private val save: (String) -> Unit, private val now: () -> Long = System::currentTimeMillis) {
    data class Link(val code: String, val label: String, val steps: List<Step>, val until: Long, val once: Boolean, val from: String)

    private val random = SecureRandom()
    private val list = ArrayList<Link>(read(stored))
    private val going = HashSet<String>()

    @Synchronized fun add(label: String, steps: JSONArray?, days: Int, once: Boolean, from: String): Link? {
        val s = Step.parse(steps) ?: return null
        val name = label.trim().take(60).ifEmpty { return null }
        list.removeAll { it.until < now() }
        if (list.size >= MAX) return null
        val code = Pairing.MARK + ByteArray(14).also(random::nextBytes).joinToString("") { "%02x".format(it) }
        return Link(code, name, s, now() + days.coerceIn(1, 366) * DAY, once, from).also { list.add(it); write() }
    }

    @Synchronized fun find(code: String?): Link? = list.firstOrNull { it.code == code && it.until >= now() }
    /** What its phone locks its request with (Sealed), as with an invitation. */
    @Synchronized fun hashes(): List<String> = list.filter { it.until >= now() }.map { Pairing.sha256(it.code) }
    /** One that works once is not done twice by two taps at one moment. False: it is being done, or was. [over] says that it is done, or did not go. */
    @Synchronized fun begins(link: Link): Boolean = !link.once || (list.any { it.code == link.code } && going.add(link.code))
    @Synchronized fun over(link: Link) { going.remove(link.code) }
    @Synchronized fun used(link: Link) { if (link.once) remove(link.code) }
    @Synchronized fun remove(code: String): Boolean = list.removeAll { it.code == code }.also { if (it) write() }
    @Synchronized fun json(): JSONArray = JSONArray(list.filter { it.until >= now() }.map { toJson(it) })

    private fun write() = save(JSONArray(list.map { toJson(it) }).toString())

    companion object {
        const val MAX = 30
        private const val DAY = 86_400_000L

        private fun toJson(l: Link) = JSONObject().put("code", l.code).put("label", l.label).put("until", l.until).put("once", l.once).put("from", l.from)
            .put("steps", JSONArray(l.steps.map { JSONObject().put("kind", it.kind).put("value", it.value) }))

        private fun read(s: String?): List<Link> = try {
            val a = JSONArray(s ?: "[]")
            (0 until a.length()).map { a.getJSONObject(it) }.mapNotNull { o ->
                Step.parse(o.optJSONArray("steps"))?.let { Link(o.getString("code"), o.getString("label"), it, o.getLong("until"), o.getBoolean("once"), o.optString("from")) }
            }
        } catch (e: Exception) { emptyList() }
    }
}
