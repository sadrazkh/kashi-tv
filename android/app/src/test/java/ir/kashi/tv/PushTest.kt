package ir.kashi.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.nio.ByteBuffer
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class PushTest {
    private fun b(s: String): ByteArray = Base64.getUrlDecoder().decode(s)
    private fun s(b: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(b)

    // a phone of the RFC's own (8291, Appendix A): its two halves and its word
    private val own = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
    private val shown = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
    private val auth = "BTBZMqHH6r4Tts7J_aSIgg"
    // and a pair for its signature
    private val d = "KBlTqNBs_ceV-f-v2rADxrhu_wEpGBZ7qDAkIpqTWAU"
    private val pub = "BIV-k3VwrP5Z6GacAAkdOTo5oS7sAxQ5iDEyPajd3a2er-tqRcFVieD34JOvAPL3j8aSIMIS64sSkrhD0zFp79U"

    private fun sent(vararg other: Pair<String, Any?>) = JSONObject(mapOf("endpoint" to "https://fcm.googleapis.com/fcm/send/abc:DEF-1_2", "p256dh" to shown, "auth" to auth, "d" to d, "pub" to pub,
        "sub" to "https://sadrazkh.github.io", "name" to "تلویزیون مامان‌بزرگ", "tv" to "0a1b2c3d") + other)
    private fun sub(phone: String = "1", lang: String = Tongue.FA, vararg other: Pair<String, Any?>) = Push.read(phone, sent(*other), lang)!!

    /** What the phone does with one. */
    private fun open(body: ByteArray, own: String = this.own, shown: String = this.shown): JSONObject {
        fun mac(key: ByteArray, what: ByteArray) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(what) }
        val salt = body.copyOf(16); val from = body.copyOfRange(21, 86); assertEquals(4096, ByteBuffer.wrap(body, 16, 4).int); assertEquals(65, body[20].toInt())
        val shared = KeyAgreement.getInstance("ECDH").run { init(Push.privateKey(b(own))); doPhase(Push.publicKey(from), true); generateSecret() }
        val one = byteArrayOf(1); val key = mac(salt, mac(mac(b(auth), shared), "WebPush: info\u0000".toByteArray() + b(shown) + from + one))
        val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, SecretKeySpec(mac(key, "Content-Encoding: aes128gcm\u0000".toByteArray() + one).copyOf(16), "AES"),
            GCMParameterSpec(128, mac(key, "Content-Encoding: nonce\u0000".toByteArray() + one).copyOf(12)))
        val plain = c.doFinal(body, 86, body.size - 86); assertEquals("the last record", 2, plain.last().toInt())
        return JSONObject(String(plain, 0, plain.size - 1, Charsets.UTF_8))
    }

    @Test fun theVectorOfTheRfc() {
        val from = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
        val out = Push.lock("When I grow up, I want to be a watermelon".toByteArray(), b(shown), b(auth), b("DGv6ra1nlYgDCS1FRnbzlw"), Push.privateKey(b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")), b(from))
        assertEquals("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN", s(out))
    }

    @Test fun thePhoneCanReadItAndTheServiceKnowsWhoItIsFrom() {
        val now = 1_800_000_000_000L
        for (n in 1..40) {          // one key in 256 begins with a zero, and so does one number of a signature
            val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
            fun fixed(i: java.math.BigInteger) = i.toByteArray().let { x -> ByteArray(maxOf(0, 32 - x.size)) + x.takeLast(32).toByteArray() }
            val w = (pair.public as ECPublicKey).w; val his = s(byteArrayOf(4) + fixed(w.affineX) + fixed(w.affineY)); val mine = s(fixed((pair.private as ECPrivateKey).s))
            val out = Push.send(sub("1", Tongue.FA, "p256dh" to his), Note.GONE, now)
            val o = open(out.body, mine, his)
            assertEquals(listOf(1, "0a1b2c3d", "تلویزیون مامان‌بزرگ وصل نیست", "شاید برق یا اینترنتش رفته. برگشت، خبر می‌دهم.", "kashi-0a1b2c3d-gone"), listOf("v", "tv", "title", "body", "tag").map { o.get(it) })
            val (word, key) = Regex("vapid t=([\\w-]+\\.[\\w-]+\\.[\\w-]+), k=([\\w-]+)").matchEntire(out.headers.getValue("Authorization"))!!.destructured
            assertEquals(pub, key); val seal = b(word.substringAfterLast('.')); assertEquals(64, seal.size)
            assertTrue(Signature.getInstance("SHA256withECDSAinP1363Format").run { initVerify(Push.publicKey(b(pub))); update(word.substringBeforeLast('.').toByteArray()); verify(seal) })
            val about = JSONObject(String(b(word.split('.')[1]))); assertEquals("https://fcm.googleapis.com", about.getString("aud")); assertEquals("https://sadrazkh.github.io", about.getString("sub"))
            assertTrue("Apple takes a day at the most", about.getLong("exp") in now / 1000 + 12 * 3600..now / 1000 + 23 * 3600); assertEquals("ES256", JSONObject(String(b(word.substringBefore('.')))).getString("alg"))
        }
        val gone = Push.send(sub(), Note.GONE, now); val back = Push.send(sub(), Note.back(News.Back(News.DARK, 7_800_000)), now); val vpn = Push.send(sub(), Note.VPN, now); val odd = Push.send(sub(lang = Tongue.EN), Note.back(News.Back("", 60_000)), now)
        assertEquals("the one takes the place of the other", gone.headers["Topic"], back.headers["Topic"]); assertTrue(gone.headers["Topic"] != vpn.headers["Topic"]); assertTrue(Regex("[\\w-]{1,32}").matches(gone.headers["Topic"]!!))
        assertEquals(setOf("Authorization", "TTL", "Urgency", "Topic", "Content-Encoding", "Content-Type"), gone.headers.keys); assertEquals("aes128gcm", gone.headers["Content-Encoding"]); assertTrue(gone.body.size < 4096)
        assertFalse("never twice the same", gone.body.contentEquals(Push.send(sub(), Note.GONE, now).body))
        assertEquals("برقش حدود ۲ ساعت و ۱۰ دقیقه قطع بود.", open(back.body).getString("body")); assertEquals("It wasn’t connected for about 1 minute.", open(odd.body).getString("body")); assertEquals("kashi-0a1b2c3d-gone", open(back.body).getString("tag"))
        assertEquals("The TV is back", open(Push.send(sub("1", Tongue.EN, "name" to " \n"), Note.back(News.Back("", 1)), now).body).getString("title"))
    }

    @Test fun onlyToTheServicesOfTheBrowsers() {
        for (u in listOf("https://fcm.googleapis.com/fcm/send/a:b", "https://web.push.apple.com/QOx-1_2", "https://api.sandbox.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/gAAA", "https://updates.push.services.mozilla.com:443/x",
            "https://wns2-am3p.notify.windows.com/w/?token=BQYAAAD%2b%3d")) assertNotNull(u, Push.read("1", sent("endpoint" to u), Tongue.FA))
        for (u in listOf("http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com:4430/x", "https://fcm.googleapis.com", "https://fcm.googleapis.com.evil.com/x", "https://evil.com/fcm.googleapis.com/x", "https://xfcm.googleapis.com/x",
            "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com@evil.com/x", "https://evil.com\\@fcm.googleapis.com/x", "https://fcm.googleapis.com\\@evil.com/x", "https://evil.com#.push.apple.com/x", "https://evil.com?.push.apple.com/x", "https://evilpush.apple.com/x",
            "https://push.apple.com/x", "https://127.0.0.1/x", "https://192.168.1.1/x", "https://fcm.googleapis.com/x#y", "https://fcm.googleapis.com/a b", "https://fcm.googleapis.com/a\r\nX: y", "https://fcm.googleapis.com/" + "a".repeat(2_000), "", " ", "x"))
            assertNull(u.take(60), Push.read("1", sent("endpoint" to u), Tongue.FA))
        assertEquals("https://updates.push.services.mozilla.com", JSONObject(String(b(Push.send(sub("1", Tongue.FA, "endpoint" to "https://updates.push.services.mozilla.com:443/x"), Note.GONE, 0).headers.getValue("Authorization").split('.')[1]))).getString("aud"))
    }

    @Test fun nothingWrongIsKept() {
        val off = s(b(shown).also { it[64] = (it[64].toInt() xor 1).toByte() })
        for ((k, all) in mapOf("p256dh" to listOf(off, s(b(shown).copyOf(33)), s(b(shown).also { it[0] = 3 }), s(ByteArray(65)), s(byteArrayOf(4) + ByteArray(64) { -1 }), "", "!", null, 5), "auth" to listOf(s(ByteArray(15)), s(ByteArray(17)), "", null),
            "d" to listOf(own, s(ByteArray(32)), s(ByteArray(32) { -1 }), s(ByteArray(31)), "", null), "pub" to listOf(shown, off, "", null), "tv" to listOf("", "0a1b2c3", "0a1b2c3d4", "../../..", null),
            "sub" to listOf("", "mailto:a@b.c", "http://a.b", "https://a.b/c", "https://a.b\"", "https://", null), "endpoint" to listOf(null, 5)))
            for (v in all) assertNull("$k $v", Push.read("1", sent(k to v), Tongue.FA))
        assertNull(Push.read("1", JSONObject(), Tongue.FA)); assertNotNull(Push.read("1", sent("sub" to "https://a.b:8443"), Tongue.FA)); assertEquals("a b", sub("1", Tongue.FA, "name" to "\u0000 a\n b ").name); assertEquals(40, sub("1", Tongue.FA, "name" to "a".repeat(99)).name.length)
    }

    @Test fun howLongItWas() {
        val ms = listOf(0L, 61_000L, 25 * 60_000L, 60 * 60_000L, 130 * 60_000L, 11 * 3_600_000L + 40 * 60_000L, 48 * 3_600_000L, 80 * 3_600_000L)
        assertEquals(listOf("۱ دقیقه", "۱ دقیقه", "۲۵ دقیقه", "۱ ساعت", "۲ ساعت و ۱۰ دقیقه", "۱۲ ساعت", "۲ روز", "۳ روز"), ms.map { Note.lasted(it) })
        assertEquals(listOf("1 minute", "1 minute", "25 minutes", "1 hour", "2 h 10 min", "12 hours", "2 days", "3 days"), Tongue.speaking(Tongue.EN) { ms.map { Note.lasted(it) } })
        for (n in listOf(Note.GONE, Note.VPN, Note.FULL, Note.HELLO) + listOf(News.DARK, News.NET, News.OFF, News.RESTART, "").map { Note.back(News.Back(it, 1)) }) for (lang in Tongue.ALL) Tongue.speaking(lang) {
            assertTrue(n.title("X").contains("X")); assertEquals(lang == Tongue.FA, (n.title("X") + n.body()).any { it in '\u0600'..'\u06ff' }); assertTrue(n.body().length < 120)
        }
    }

    // ---- the phones, and what is on its way to them

    private var saved: String? = null
    private var now = 1_800_000_000_000L
    private var elapsed = 0L
    private var answer: (Push.Send) -> Int = { 201 }
    /** Written to by several at once, where all are told in one moment. */
    private val out: MutableList<Push.Send> = java.util.Collections.synchronizedList(ArrayList())
    private fun pushes(stored: String? = null) = Pushes(stored, { saved = it }, { now }, { elapsed }) { out += it; answer(it) }
    private fun told() = out.map { open(it.body).getString("title") }.also { out.clear() }
    private val hers = "endpoint" to "https://web.push.apple.com/hers"

    @Test fun aPhoneIsKeptOnceItsServiceTookOne() {
        val p = pushes()
        for (no in listOf<(Push.Send) -> Int>({ 403 }, { 410 }, { 301 }, { throw IOException("fcm.googleapis.com") })) { answer = no; val said = p.add(sub())!!; assertFalse(said, "googleapis" in said); assertFalse(p.has("1")); assertNull(saved) }
        answer = { 201 }; out.clear(); assertNull(p.add(sub())); assertTrue(p.has("1")); assertFalse(p.has("2")); assertEquals(listOf("خبرهای تلویزیون مامان‌بزرگ از این به بعد می‌آید"), told())
        assertNull(p.add(sub("2", Tongue.EN, hers, "name" to "Mum’s TV"))); assertEquals(listOf("You’ll get news of Mum’s TV from now on"), told())
        // it outlives a restart, and one phone is there once: with another name, or paired anew
        val q = pushes(saved); assertTrue(q.has("1") && q.has("2")); assertNull(q.add(sub("1", Tongue.FA, "name" to "پذیرایی"))); out.clear()
        assertNull(q.add(sub("3", Tongue.EN, hers))); assertFalse(q.has("2")); out.clear(); q.tell(Note.GONE); q.work(); assertEquals(setOf("پذیرایی وصل نیست", "تلویزیون مامان‌بزرگ isn’t connected"), told().toSet())
        // a language that changed, a phone that wants no more, and one that is not paired any more
        val n = q.n; q.speaks("1", Tongue.FA); q.speaks("9", Tongue.EN); assertEquals(n, q.n); q.speaks("1", Tongue.EN); assertTrue(q.n != n)
        assertEquals(listOf("پذیرایی isn’t connected", "تلویزیون مامان‌بزرگ isn’t connected"), q.ready(Note.GONE).map { open(it.body).getString("title") }.sortedBy { "پذیرایی" !in it })
        q.remove("1"); assertFalse(q.has("1")); q.only(listOf("3", "4")); assertTrue(q.has("3")); q.only(listOf("4")); assertFalse(q.has("3")); assertEquals("[]", saved)
        assertFalse("what is kept is broken", pushes("[{}]").has("1"))
    }

    @Test fun noMoreThanTheRelayTakes() {
        val p = pushes(); repeat(Pushes.MAX) { assertNull(p.add(sub("$it", Tongue.FA, "endpoint" to "https://fcm.googleapis.com/$it"))) }
        assertNotNull(p.add(sub("x", Tongue.FA, "endpoint" to "https://fcm.googleapis.com/x"))); assertNull("one of them again", p.add(sub("3", Tongue.FA, "endpoint" to "https://fcm.googleapis.com/3b"))); assertEquals(Pushes.MAX, p.ready(Note.GONE).size)
    }

    @Test fun aDeadOneIsForgotten() {
        for (dead in listOf(404, 410)) {
            val p = pushes(); assertNull(p.add(sub())); assertNull(p.add(sub("2", Tongue.FA, hers))); out.clear(); val n = p.n
            answer = { if ("apple" in it.url) dead else 201 }; p.tell(Note.GONE); p.work(); assertEquals(2, out.size); assertFalse(p.has("2")); assertTrue(p.has("1")); assertFalse("hers" in saved!!); assertTrue(p.n != n)
            out.clear(); elapsed += 3_600_000; p.work(); assertEquals(0, out.size); answer = { 201 }
        }
        // refused for another reason: the phone stays, and this one push is let go
        val p = pushes(); assertNull(p.add(sub())); out.clear(); answer = { 403 }; p.tell(Note.VPN); p.work(); elapsed += 3_600_000; p.work(); assertEquals(1, out.size); assertTrue(p.has("1"))
    }

    @Test fun whatDidNotGetThereIsTriedAgain() {
        val p = pushes(); assertNull(p.add(sub())); out.clear()
        for (no in listOf<(Push.Send) -> Int>({ throw IOException() }, { 429 }, { 503 })) {
            answer = no; p.tell(Note.GONE); p.work(); p.work(); assertEquals("not at once", 1, out.size); elapsed += 15_000; p.work(); assertEquals(2, out.size); elapsed += 15_000; p.work(); assertEquals("and more and more slowly", 2, out.size)
            answer = { 201 }; elapsed += 15_000; p.work(); assertEquals(3, out.size); elapsed += 3_600_000; p.work(); assertEquals("once it is there", 3, out.size); out.clear()
        }
        // what is out of date by then is not said any more
        answer = { 503 }; p.tell(Note.GONE); p.tell(Note.VPN); p.work(); out.clear(); p.tell(Note.back(News.Back(News.NET, 900_000))); answer = { 201 }; elapsed += 15_000; p.work()
        assertEquals(setOf("تلویزیون مامان‌بزرگ برگشت", "فیلترشکن تلویزیون مامان‌بزرگ وصل نمی‌شود"), told().toSet())
        // some hours, and not for ever
        answer = { 503 }; p.tell(Note.GONE); repeat(2_000) { p.work(); elapsed += 15_000 }; assertTrue("${out.size}", out.size in 10..30); out.clear(); answer = { 201 }; p.work(); assertEquals(0, out.size)
        // nor for a phone that is gone meanwhile
        answer = { 503 }; p.tell(Note.GONE); p.work(); out.clear(); p.remove("1"); elapsed += 3_600_000; p.work(); assertEquals(0, out.size)
    }

    @Test fun somebodyWaitsBeforeTheTv() {
        val p = pushes(); assertNull(p.add(sub())); assertNull(p.add(sub("2", Tongue.EN, hers, "name" to "Mum’s TV"))); out.clear()
        assertEquals(setOf("1", "2"), p.atOnce(Note.call(mine = false), { true })); assertEquals(setOf("تلویزیون مامان‌بزرگ: به من زنگ بزن", "Mum’s TV: call me"), told().toSet()); p.work(); assertEquals("once each", 0, out.size)
        assertEquals(setOf("2"), p.atOnce(Note.call(mine = true), { it == "2" })); assertEquals(1, told().size); assertEquals(emptySet<String>(), p.atOnce(Note.call(true), { it == "9" }))
        // the one that did not get it is told later, and only that one
        answer = { if ("apple" in it.url) 503 else 201 }; assertEquals(setOf("1"), p.atOnce(Note.call(false), { true })); out.clear(); answer = { 201 }; p.work(); assertEquals(listOf("Mum’s TV: call me"), told())
        // a service that never answers is not waited for
        answer = { if ("apple" in it.url) Thread.sleep(1_500); 201 }; val from = System.nanoTime(); assertEquals(setOf("1"), p.atOnce(Note.call(false), { true }, wait = 300)); assertTrue((System.nanoTime() - from) / 1_000_000 < 1_200)
        Thread.sleep(1_600); answer = { 201 }; out.clear(); p.tell(Note.calls("سارا")) { it == "1" }; p.tell(Note.GONE) { false }; p.work(); assertTrue(told().contains("تلویزیون مامان‌بزرگ: سارا زنگ می‌زند"))
    }

    @Test fun whatTheFamilyIsToldOfMessages() {
        val m = VoiceMail.Mail("1", "p", "سارا", false, 0, 0, 0); val r = Reminders.Reminder("12345", "قرص فشار", 540)
        val all = listOf(Note.call(true), Note.call(false), Note.calls("X"), Note.seen(m), Note.seen(m.copy(video = true)), Note.missed(r, true), Note.missed(r, false))
        for (n in all) for (lang in Tongue.ALL) Tongue.speaking(lang) { assertTrue(n.title("خانه").startsWith("خانه: ")); assertTrue(n.body(), n.body().length in 5..150); assertTrue(n.tag.length <= 64) }
        assertEquals("«سلام»", Note.seen(m.copy(text = "سلام")).body()); assertEquals(83, Note.seen(m.copy(text = "س".repeat(300))).body().length); assertEquals("two reminders are two", 2, setOf(Note.missed(r, true).tag, Note.missed(r.copy(id = "2"), true).tag).size)
    }

    // ---- what is left with the relay

    @Test fun theRelayIsAskedAnewWhereSomethingChanged() {
        val w = Watch { elapsed }; val a = Watch.Ask(1, Watch.AFTER, 3, 0)
        assertTrue(w.due(a)); assertFalse(w.knows(1)); w.took(a, null); assertFalse(w.due(a)); assertTrue(w.knows(1)); assertNull(w.gone)
        for (other in listOf(a.copy(line = 2), a.copy(after = 0), a.copy(whom = 4), a.copy(clock = 9))) assertTrue("$other", w.due(other)); assertFalse(w.knows(2))
        elapsed += 3 * 3_600_000L; assertFalse(w.due(a)); elapsed += 3_600_000; assertTrue("long before its signatures are too old", w.due(a))
        // it was not reached: again in a while, and at once where something else is to be said, as the box may be about to end
        w.missed(a); assertTrue(w.failing); assertFalse(w.due(a)); assertFalse(w.knows(1)); assertTrue(w.due(a.copy(after = 0))); elapsed += 30_000; assertTrue(w.due(a)); w.took(a, null); assertFalse(w.failing)
        // it had told the phones five minutes ago, after the ten it waited
        w.took(a.copy(line = 2), 300_000); assertEquals(900_000L, w.gone); w.gone = null; w.took(a.copy(after = Watch.RESTARTS), null); w.took(a, 60_000); assertEquals(1_260_000L, w.gone)
    }
}
