package ir.kashi.tv

import org.json.JSONObject
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs

/**
 * What goes by the relay itself is locked between phone and box (web/app/seal.js): it carries it, and can neither read nor change
 * it, nor bring it a second time. Both know the hash of the phone's key ([Pairing]), and the key itself never comes this way.
 */
class Sealed(private val now: () -> Long = { System.nanoTime() / 1_000_000 }) {
    private class Lock(val name: String, val key: SecretKeySpec)
    /** A request as the phone locked it. [hash]: of the key or the invitation it did so with. */
    class Ask internal constructor(val hash: String, val method: String, val path: String, val query: Map<String, String>, val body: ByteArray, internal val e: String, internal val t: Long, internal val n: String)

    private val random = SecureRandom()
    /** Another one for each start: what was heard before it is not known any more, so nothing from then is taken. */
    private val e = hex(ByteArray(8).also(random::nextBytes))
    private val locks = ConcurrentHashMap<String, Lock>()
    private val seen = LinkedHashMap<String, Long>()

    private fun lock(hash: String) = locks.getOrPut(hash) {
        fun make(what: String) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(hash.toByteArray(), "HmacSHA256")); doFinal(what.toByteArray()) }
        Lock(hex(make("kashi sealed name").copyOf(8)), SecretKeySpec(make("kashi sealed key"), "AES"))
    }

    private fun cipher(mode: Int, hash: String, iv: ByteArray, about: String) = Cipher.getInstance("AES/GCM/NoPadding").apply { init(mode, lock(hash).key, GCMParameterSpec(128, iv)); updateAAD(about.toByteArray()) }

    /** Null: with none of these [hashes], or somebody changed it on its way. */
    fun open(b: ByteArray, hashes: List<String>): Ask? {
        if (b.size <= 37 || b[0] != ONE) return null
        val name = hex(b.copyOfRange(1, 9)); val hash = hashes.firstOrNull { lock(it).name == name } ?: return null
        return try {
            val all = cipher(Cipher.DECRYPT_MODE, hash, b.copyOfRange(9, 21), "ask").doFinal(b, 21, b.size - 21); val end = all.indexOf('\n'.code.toByte())
            val o = JSONObject(String(all, 0, end, Charsets.UTF_8)); val q = o.getJSONObject("q")
            Ask(hash, o.getString("m"), o.getString("p"), q.keys().asSequence().associateWith { q.getString(it) }, all.copyOfRange(end + 1, all.size), o.getString("e"), o.getLong("t"), o.getString("n"))
        } catch (x: Exception) { null }
    }

    /** Not one that was here already, and not from before this start: else the phone hears the time here, and asks once more. */
    @Synchronized fun fresh(a: Ask): Boolean {
        val t = now(); seen.values.removeAll { t - it >= WINDOW * 2 }
        if (a.e != e || abs(t - a.t) > WINDOW || a.n in seen) return false
        seen[a.n] = t
        return true
    }

    fun close(a: Ask, r: Api.Reply): ByteArray {
        val iv = ByteArray(12).also(random::nextBytes); val c = cipher(Cipher.ENCRYPT_MODE, a.hash, iv, "answer ${a.n}")
        val head = JSONObject().put("s", r.status).put("c", r.type).put("e", e).put("t", now()).toString() + "\n"
        return byteArrayOf(ONE) + iv + (c.update(head.toByteArray()) ?: ByteArray(0)) + c.doFinal(r.body)
    }

    private companion object {
        const val ONE: Byte = 1
        const val WINDOW = 5 * 60_000L
        fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    }
}
