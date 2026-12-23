package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Which phones may control the box. A phone pairs with the six digits the TV shows (its QR carries
 * them too), and only while the TV shows them: being on the Wi-Fi is not enough. It gets a token;
 * the box keeps the token's hash. The first phone is the owner's, and so is one paired while the TV
 * is told to make it one ([ownerNext]): a box whose address changed is a new site to a phone's
 * browser, so the owner's phone comes back with no token.
 */
class Pairing(
    stored: String?,
    private val save: (String) -> Unit,
    private val now: () -> Long = System::currentTimeMillis
) {
    data class Device(val id: String, val name: String, val owner: Boolean, val hash: String, val since: Long)

    private val random = SecureRandom()
    private val list = ArrayList<Device>(read(stored))
    private var misses = 0

    private val _code = MutableStateFlow<String?>(null)
    /** What the TV shows now; null: the pairing screen is closed and nothing can pair. */
    val code: StateFlow<String?> = _code

    private val _ownerNext = MutableStateFlow(false)
    /** Whether the next phone becomes an owner's. */
    val ownerNext: StateFlow<Boolean> = _ownerNext

    @Synchronized fun open() { misses = 0; _ownerNext.value = list.none { it.owner }; _code.value = newCode() }
    /** Pressed on the TV itself. */
    @Synchronized fun makeNextOwner() { _ownerNext.value = true }
    @Synchronized fun close() { _code.value = null }

    /** The new phone's token, or null. Five wrong guesses change the code, so guessing never closes in on it. */
    @Synchronized fun pair(given: String, name: String): String? {
        val wanted = _code.value ?: return null
        if (!same(given, wanted)) {
            if (++misses >= MAX_MISSES) { misses = 0; _code.value = newCode() }
            return null
        }
        val token = hex(ByteArray(32).also(random::nextBytes))
        list.add(Device(hex(ByteArray(4).also(random::nextBytes)), name.trim().take(30).ifEmpty { "گوشی" }, _ownerNext.value, sha256(token), now()))
        _code.value = null
        write()
        return token
    }

    @Synchronized fun device(token: String?): Device? {
        if (token.isNullOrEmpty()) return null
        val h = sha256(token)
        return list.firstOrNull { same(it.hash, h) }
    }

    @Synchronized fun devices(): List<Device> = list.toList()

    /** Nobody removes the phone in their own hand: with no owner left, whoever pairs next would become it. */
    @Synchronized fun remove(id: String, by: Device): Boolean = list.removeAll { it.id == id && it.id != by.id }.also { if (it) write() }

    private fun newCode() = (random.nextInt(900_000) + 100_000).toString()

    private fun write() = save(JSONArray(list.map {
        JSONObject().put("id", it.id).put("name", it.name).put("owner", it.owner).put("hash", it.hash).put("since", it.since)
    }).toString())

    companion object {
        const val MAX_MISSES = 5

        private fun read(s: String?): List<Device> = try {
            val a = JSONArray(s ?: "[]")
            (0 until a.length()).map { i -> a.getJSONObject(i) }
                .map { Device(it.getString("id"), it.getString("name"), it.getBoolean("owner"), it.getString("hash"), it.optLong("since")) }
        } catch (e: Exception) { emptyList() }

        private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
        private fun sha256(s: String) = hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray()))
        private fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())
    }
}
