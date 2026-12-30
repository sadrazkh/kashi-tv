package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Which phones may control the box; each of them may do everything. A phone pairs with the six digits
 * the TV shows (its QR carries them too), and only while the TV shows them: being on the Wi-Fi is not
 * enough. Or with an invitation a paired phone made for it, from anywhere, once and within a day. It
 * gets a token; of tokens and invitations the box keeps the hash alone.
 */
class Pairing(
    stored: String?,
    private val save: (String) -> Unit,
    private val now: () -> Long = System::currentTimeMillis
) {
    data class Device(val id: String, val name: String, val hash: String, val since: Long)
    private class Invitation(val hash: String, val until: Long)

    private val random = SecureRandom()
    private val list = ArrayList<Device>()
    private val invitations = ArrayList<Invitation>()
    private var misses = 0
    /** Since the TV opened that screen. */
    private var guesses = 0

    private val _code = MutableStateFlow<String?>(null)
    /** What the TV shows now; null: the pairing screen is closed and only an invitation pairs. */
    val code: StateFlow<String?> = _code

    init {
        runCatching {
            // before 0.4 the devices stood alone, and each said whether it was the manager's
            val s = stored ?: "{}"
            val o = if (s.startsWith("[")) JSONObject().put("devices", JSONArray(s)) else JSONObject(s)
            list += all(o.optJSONArray("devices")) { Device(it.getString("id"), it.getString("name"), it.getString("hash"), it.optLong("since")) }
            invitations += all(o.optJSONArray("invitations")) { Invitation(it.getString("hash"), it.getLong("until")) }
        }
    }

    @Synchronized fun open() { misses = 0; guesses = 0; _code.value = newCode() }
    @Synchronized fun close() { _code.value = null }

    /** A code for one new phone. */
    @Synchronized fun invite(): String {
        val code = MARK + hex(ByteArray(14).also(random::nextBytes))
        invitations.removeAll { it.until < now() }
        while (invitations.size >= MAX_INVITATIONS) invitations.removeAt(0)
        invitations.add(Invitation(sha256(code), now() + DAY))
        write()
        return code
    }

    /**
     * The new phone's token, or null. Five wrong guesses change the TV's code, so guessing never closes
     * in on it, and after [MAX_GUESSES] that screen closes: nobody types that badly. An invitation is too long to guess, and a wrong one is no guess at the TV's.
     */
    @Synchronized fun pair(given: String, name: String): String? {
        if (isInvitation(given)) {
            val h = sha256(given)
            if (!invitations.removeAll { same(it.hash, h) && it.until >= now() }) return null
        } else {
            val wanted = _code.value ?: return null
            if (!same(given, wanted)) {
                if (++guesses >= MAX_GUESSES) _code.value = null else if (++misses >= MAX_MISSES) { misses = 0; _code.value = newCode() }
                return null
            }
            _code.value = null
        }
        val token = MARK + hex(ByteArray(30).also(random::nextBytes))
        list.add(Device(hex(ByteArray(4).also(random::nextBytes)), name.trim().take(30).ifEmpty { tx("گوشی", "Phone") }, sha256(token), now()))
        write()
        return token
    }

    @Synchronized fun device(token: String?): Device? {
        if (token.isNullOrEmpty()) return null
        val h = sha256(token)
        return list.firstOrNull { same(it.hash, h) }
    }

    @Synchronized fun devices(): List<Device> = list.toList()

    /** What a request that comes by the relay may be locked with (Sealed): a phone's, or that of an invitation nobody has used. */
    @Synchronized fun hashes(): List<String> = list.map { it.hash } + invitations.filter { it.until >= now() }.map { it.hash }
    @Synchronized fun byHash(hash: String): Device? = list.firstOrNull { it.hash == hash }

    /** One that is paired already, on another box or in its backup, is in here too (BackupBox). */
    @Synchronized fun keep(d: Device) { if (list.none { it.hash == d.hash }) { list.add(d); write() } }

    /** Nobody removes the phone in their own hand. The invitations go with it: it may have made one, to come back by. */
    @Synchronized fun remove(id: String, by: Device): Boolean = list.removeAll { it.id == id && it.id != by.id }.also { if (it) { invitations.clear(); write() } }

    private fun newCode() = (random.nextInt(900_000) + 100_000).toString()

    /** Both at once: an invitation is used up in the same moment its phone is in. */
    private fun write() = save(JSONObject()
        .put("devices", JSONArray(list.map { JSONObject().put("id", it.id).put("name", it.name).put("hash", it.hash).put("since", it.since) }))
        .put("invitations", JSONArray(invitations.map { JSONObject().put("hash", it.hash).put("until", it.until) })).toString())

    companion object {
        /** Says to the phone that this box takes what comes by the relay locked: with such a key or invitation it sends nothing else there (web/app/seal.js). */
        private const val MARK = "5ea1"
        const val MAX_MISSES = 5
        const val MAX_GUESSES = 20
        const val MAX_INVITATIONS = 5
        private const val DAY = 86_400_000L

        /** 112 bits in hex, unlike the TV's six digits: the relay may bring it too. */
        fun isInvitation(code: String) = Regex("[0-9a-f]{32}").matches(code)

        private fun <T> all(a: JSONArray?, of: (JSONObject) -> T): List<T> = (0 until (a?.length() ?: 0)).map { of(a!!.getJSONObject(it)) }

        private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
        private fun sha256(s: String) = hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray()))
        private fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())
    }
}
