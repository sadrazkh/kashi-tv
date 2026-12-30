package ir.kashi.tv

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** What comes by the relay itself, locked. The phone's own end is tested in tests/seal.js. */
class SealedTest {
    /** The phone's end: with a key or an invitation. */
    class Phone(secret: String) {
        val hash = MessageDigest.getInstance("SHA-256").digest(secret.toByteArray()).joinToString("") { "%02x".format(it) }
        private fun make(what: String) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(hash.toByteArray(), "HmacSHA256")); doFinal(what.toByteArray()) }
        private fun cipher(mode: Int, iv: ByteArray, about: String) = Cipher.getInstance("AES/GCM/NoPadding").apply { init(mode, SecretKeySpec(make("kashi sealed key"), "AES"), GCMParameterSpec(128, iv)); updateAAD(about.toByteArray()) }
        private var count = 0
        private var e = ""
        var t = 0L
        var n = ""

        fun ask(path: String, body: String = "", method: String = "POST"): ByteArray {
            n = hash.take(12) + "%012x".format(++count); val iv = ByteArray(12) { (count + it).toByte() }
            val head = JSONObject().put("m", method).put("p", path).put("q", JSONObject()).put("e", e).put("t", t).put("n", n).toString() + "\n"
            return byteArrayOf(1) + make("kashi sealed name").copyOf(8) + iv + cipher(Cipher.ENCRYPT_MODE, iv, "ask").doFinal((head + body).toByteArray())
        }

        fun read(b: ByteArray, of: String = n): Pair<JSONObject, ByteArray> {
            assertEquals(1, b[0].toInt()); val all = cipher(Cipher.DECRYPT_MODE, b.copyOfRange(1, 13), "answer $of").doFinal(b, 13, b.size - 13); val end = all.indexOf(10.toByte())
            return JSONObject(String(all, 0, end, Charsets.UTF_8)).also { e = it.getString("e"); t = it.getLong("t") } to all.copyOfRange(end + 1, all.size)
        }
    }

    private var now = 1_000_000L
    private val phone = Phone("5ea1" + "ab".repeat(30))

    @Test fun readsWhatAPhoneWrites() {
        // from tests/seal.js, where chance is all sevens
        val same = SAME.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        val a = Sealed().open(same, listOf("0".repeat(64), phone.hash))!!
        assertEquals(listOf("POST", "/api/message", mapOf("lang" to "en"), """{"text":"سلام"}""", "07".repeat(12), phone.hash), listOf(a.method, a.path, a.query, String(a.body), a.n, a.hash))
        assertNull("another phone's", Sealed().open(same, listOf("0".repeat(64)))); assertNull(Sealed().open(same, emptyList()))
        for (i in same.indices) assertNull("changed at $i", Sealed().open(same.copyOf().also { it[i] = (it[i].toInt() xor 1).toByte() }, listOf(phone.hash)))
        for (n in 0 until same.size) assertNull("cut at $n", Sealed().open(same.copyOf(n), listOf(phone.hash)))
    }

    @Test fun eachOneCountsOnceAndNotForLong() {
        val box = Sealed { now }; fun open(b: ByteArray) = box.open(b, listOf(phone.hash))!!
        val first = open(phone.ask("/api/state")); assertFalse("it does not know the time here yet", box.fresh(first))
        val (head, body) = phone.read(box.close(first, Api.Reply(425, "application/json", "{}".toByteArray())))
        assertEquals(425, head.getInt("s")); assertEquals("application/json", head.getString("c")); assertEquals("{}", String(body)); assertEquals(now, phone.t)
        val b = phone.ask("/api/power"); assertTrue(box.fresh(open(b))); assertFalse("a second time", box.fresh(open(b)))
        now += 299_000; assertFalse(box.fresh(open(b))); val late = phone.ask("/api/power"); assertTrue(box.fresh(open(late)))
        now += 301_000; assertFalse("too old", box.fresh(open(b))); now += 600_000; assertFalse("and forgotten", box.fresh(open(b))); assertFalse(box.fresh(open(late)))
        phone.t = now + 301_000; assertFalse("from tomorrow", box.fresh(open(phone.ask("/api/power"))))
        phone.t = now; val good = phone.ask("/api/power"); assertFalse("Kashi was started anew", Sealed { now }.run { fresh(open(good, listOf(phone.hash))!!) }); assertTrue(box.fresh(open(good)))
    }

    @Test fun anAnswerIsForItsRequestAlone() {
        val box = Sealed { now }; val a = box.open(phone.ask("/api/a"), listOf(phone.hash))!!; val n = phone.n; val b = box.open(phone.ask("/api/b"), listOf(phone.hash))!!
        val bytes = ByteArray(70_000) { it.toByte() }; val out = box.close(a, Api.Reply(200, "image/jpeg", bytes)); assertArrayEquals(bytes, phone.read(out, n).second)
        assertTrue(runCatching { phone.read(out, phone.n) }.isFailure); assertFalse(String(out, Charsets.ISO_8859_1).contains("image/jpeg"))
        assertFalse("never twice the same", box.close(b, Api.Reply(200, "a", bytes)).contentEquals(box.close(b, Api.Reply(200, "a", bytes))))
    }

    private companion object {
        const val SAME = "019c378a1c2379233e0707070707070707070707071f2470be540697a36ee6ebabb9d54bff5a9f5267c40a9d2c15cd95f946832051c4ac4f44d0c01d01fd9d7279db9d032ffe44a04019055f3d67b8517b2c011dfd2b584126df0426c64e178bea4fea81e676795ecf44700422345d852d452f133b50814380141a52d737c1b7933da6d1248614f172b992397b200af74b32e857b706"
    }
}
