package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigInteger
import java.nio.ByteBuffer
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.PublicKey
import java.security.SecureRandom
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECFieldFp
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.concurrent.thread

/**
 * A push from the box to a phone that has Kashi closed: Web Push (RFC 8030) by the service of the phone's own maker, which cannot read it:
 * locked for that one phone (RFC 8291), and signed with the key it gave the box for that (RFC 8292). Nothing Android in it.
 */
object Push {
    /** Where one phone gets its news, and what it calls this TV. [phone]: its id among the paired ones. All bytes in base64url, as the phone gave them. */
    class Sub(val phone: String, val endpoint: String, val p256dh: String, val auth: String, val d: String, val pub: String, val sub: String, val name: String, val tv: String, val lang: String) {
        fun json(): JSONObject = JSONObject().put("phone", phone).put("endpoint", endpoint).put("p256dh", p256dh).put("auth", auth).put("d", d).put("pub", pub).put("sub", sub).put("name", name).put("tv", tv).put("lang", lang)
        fun speaking(lang: String) = Sub(phone, endpoint, p256dh, auth, d, pub, sub, name, tv, lang)
    }

    /** One ready to go, by whoever sends it. */
    class Send(val url: String, val headers: Map<String, String>, val body: ByteArray)

    /** The services of the browsers and nobody else: the box knocks at no address only because a phone named it. */
    private val END = Regex("(https://(?:fcm\\.googleapis\\.com|updates\\.push\\.services\\.mozilla\\.com|(?:[a-z0-9-]{1,63}\\.){1,4}(?:push\\.apple\\.com|notify\\.windows\\.com)))(?::443)?/[A-Za-z0-9._~:/?&=%+,;@!$'()*-]{1,1900}")
    private val ORIGIN = Regex("https://[a-z0-9.-]{1,200}(:\\d{1,5})?")
    private val TV = Regex("[0-9a-fA-F]{8}")

    /** What a phone sent, once all of it is right; null: something is not. */
    fun read(phone: String, o: JSONObject, lang: String): Sub? = runCatching {
        val s = Sub(phone, o.getString("endpoint"), o.getString("p256dh"), o.getString("auth"), o.getString("d"), o.getString("pub"), o.getString("sub"),
            o.optString("name").filterNot { it.isISOControl() }.trim().take(40), o.getString("tv"), lang)
        val own = privateKey(bytes(s.d, 32)); val shown = publicKey(bytes(s.pub, 65))
        publicKey(bytes(s.p256dh, 65)); bytes(s.auth, 16)
        // the two halves of its key belong together, or the service would refuse each push
        val word = s.pub.toByteArray(); val seal = Signature.getInstance(SIGN).run { initSign(own); update(word); sign() }
        s.takeIf { END.matches(s.endpoint) && ORIGIN.matches(s.sub) && TV.matches(s.tv) && Signature.getInstance(SIGN).run { initVerify(shown); update(word); verify(seal) } }
    }.getOrNull()

    private fun bytes(text: String, size: Int): ByteArray = Base64.getUrlDecoder().decode(text).also { require(it.size == size) }
    private fun text(b: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(b)

    // ---- the keys: all of them on the one curve of Web Push

    private const val SIGN = "SHA256withECDSA"
    private fun pair() = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    private val curve: ECParameterSpec by lazy { (pair().public as ECPublicKey).params }

    fun privateKey(d: ByteArray): PrivateKey {
        val n = BigInteger(1, d); require(n.signum() > 0 && n < curve.order)
        return KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(n, curve))
    }

    /** A point that is not on the curve would give the box's own keys away to who made it up. */
    fun publicKey(b: ByteArray): PublicKey {
        require(b.size == 65 && b[0].toInt() == 4)
        val x = BigInteger(1, b.copyOfRange(1, 33)); val y = BigInteger(1, b.copyOfRange(33, 65)); val p = (curve.curve.field as ECFieldFp).p
        require(x < p && y < p && (y * y - (x * x * x + curve.curve.a * x + curve.curve.b)).mod(p).signum() == 0)
        return KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(ECPoint(x, y), curve))
    }

    private fun point(k: ECPublicKey): ByteArray = byteArrayOf(4) + fixed(k.w.affineX) + fixed(k.w.affineY)
    /** 32 bytes, however many of them it takes. */
    private fun fixed(n: BigInteger): ByteArray = n.toByteArray().let { b -> if (b.size > 32) b.copyOfRange(b.size - 32, b.size) else ByteArray(32 - b.size) + b }

    // ---- the lock (RFC 8291, and RFC 8188 with a single record)

    private fun mac(key: ByteArray, what: ByteArray): ByteArray = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(what) }

    /** Only the phone with the other half of [to] opens it. [salt], [mine] and [shown] are new each time; the tests give those of the RFC. */
    fun lock(plain: ByteArray, to: ByteArray, auth: ByteArray, salt: ByteArray, mine: PrivateKey, shown: ByteArray): ByteArray {
        val shared = KeyAgreement.getInstance("ECDH").run { init(mine); doPhase(publicKey(to), true); generateSecret() }
        val both = mac(mac(auth, shared), "WebPush: info\u0000".toByteArray() + to + shown + byteArrayOf(1))
        val key = mac(salt, both)
        fun part(name: String, size: Int) = mac(key, "Content-Encoding: $name\u0000".toByteArray() + byteArrayOf(1)).copyOf(size)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, SecretKeySpec(part("aes128gcm", 16), "AES"), GCMParameterSpec(128, part("nonce", 12))) }
        return salt + ByteBuffer.allocate(5).putInt(4096).put(65.toByte()).array() + shown + c.doFinal(plain + byteArrayOf(2))
    }

    private fun lock(plain: ByteArray, s: Sub): ByteArray {
        val mine = pair()
        return lock(plain, bytes(s.p256dh, 65), bytes(s.auth, 16), ByteArray(16).also(SecureRandom()::nextBytes), mine.private, point(mine.public as ECPublicKey))
    }

    // ---- who sends it (RFC 8292)

    /** Apple takes none that is good for more than a day, and the box's clock may be some minutes wrong. The relay holds one for hours before it is sent. */
    private const val GOOD = 20 * 3600L

    /** Java puts the two numbers of a signature in a wrapping of their own; here they stand side by side. */
    private fun bare(der: ByteArray): ByteArray {
        val r = der.copyOfRange(4, 4 + der[3]); val s = der.copyOfRange(6 + der[3], 6 + der[3] + der[5 + der[3]])
        return fixed(BigInteger(1, r)) + fixed(BigInteger(1, s))
    }

    private fun signed(s: Sub, now: Long): String {
        // an origin has no port where it is the usual one
        val about = JSONObject().put("aud", END.matchEntire(s.endpoint)!!.groupValues[1]).put("exp", now / 1000 + GOOD).put("sub", s.sub)
        val word = text("""{"typ":"JWT","alg":"ES256"}""".toByteArray()) + "." + text(about.toString().toByteArray())
        return "vapid t=$word.${text(bare(Signature.getInstance(SIGN).run { initSign(privateKey(bytes(s.d, 32))); update(word.toByteArray()); sign() }))}, k=${s.pub.trimEnd('=')}"
    }

    /** [note] for this phone, as it is now: [now] is a right time. */
    fun send(s: Sub, note: Note, now: Long): Send = Tongue.speaking(s.lang) {
        val tag = "kashi-${s.tv}-${note.tag}"
        val say = JSONObject().put("v", 1).put("tv", s.tv).put("title", note.title(s.name.ifEmpty { tx("تلویزیون", "The TV") })).put("body", note.body()).put("tag", tag)
        Send(s.endpoint, mapOf("Authorization" to signed(s, now), "TTL" to "86400", "Urgency" to (if (note.soon) "high" else "normal"),
            // one that has not arrived yet gives way to the next of its kind; which kind that is stays between the box and the phone
            "Topic" to text(MessageDigest.getInstance("SHA-256").digest("${s.auth} $tag".toByteArray())).take(32),
            "Content-Encoding" to "aes128gcm", "Content-Type" to "application/octet-stream"), lock(say.toString().toByteArray(), s))
    }
}

/** What a phone is told, in its language and with the name it gave the TV. On the phone it takes the place of an earlier one with this [tag]. */
class Note(val tag: String, val soon: Boolean, val title: (String) -> String, val body: () -> String) {
    companion object {
        /** The relay has this one, and says it for a box that cannot. */
        val GONE = Note("gone", true, { tx("$it وصل نیست", "$it isn’t connected") }, { tx("شاید برق یا اینترنتش رفته. برگشت، خبر می‌دهم.", "Its power or internet may be out. I’ll tell you when it’s back.") })
        val VPN = Note("vpn", false, { tx("فیلترشکن $it وصل نمی‌شود", "The VPN on $it won’t connect") }, { tx("ده دقیقه است که هر چه کردم وصل نشد. در کاشی یک سرور دیگر را امتحان کن.", "I’ve been trying for ten minutes. Try another server in Kashi.") })
        val FULL = Note("full", false, { tx("حافظه‌ی $it دارد پر می‌شود", "$it is nearly full") }, { tx("کمتر از ۵۰۰ مگابایت جا مانده. یکی دو فیلم یا برنامه را پاک کن.", "Less than 500 MB is left. Delete a film or an app or two.") })
        val HELLO = Note("hello", false, { tx("خبرهای $it از این به بعد می‌آید", "You’ll get news of $it from now on") }, { tx("اگر برق یا اینترنتش رفت و وقتی که برگشت، خبر می‌دهم.", "I’ll tell you if its power or internet goes, and when it’s back.") })

        fun back(b: News.Back) = Note("gone", true, { tx("$it برگشت", "$it is back") }, {
            val t = lasted(b.ms)
            when (b.what) {
                News.DARK -> tx("برقش حدود $t قطع بود.", "Its power was out for about $t.")
                News.NET -> tx("حدود $t اینترنت نداشت.", "It had no internet for about $t.")
                News.OFF -> tx("از خود تلویزیون خاموش شده بود، حدود $t.", "It was switched off at the TV, for about $t.")
                News.RESTART -> tx("از گوشی از نو روشن شد، و حدود $t طول کشید.", "It was restarted from a phone, and that took about $t.")
                else -> tx("حدود $t وصل نبود.", "It wasn’t connected for about $t.")
            }
        })

        /** Whoever is before the TV wants to be called: by this phone, or by any. */
        fun call(mine: Boolean) = Note("call", true, { tx("$it: به من زنگ بزن", "$it: call me") }, {
            if (mine) tx("همین الان زیر پیامت «به من زنگ بزن» را زدند.", "They pressed “Call me” under your message just now.") else tx("همین الان روی تلویزیون «به من زنگ بزن» را زدند.", "They pressed “Call me” on the TV just now.")
        })
        /** «قفل کودک»: somebody asks for a leave, with the phone [name] or, where that is empty, before the TV. */
        fun asks(name: String, why: Lock.Why, label: () -> String) = Note("lock", true, { tx("$it: اجازه می‌خواهند", "$it: asking for leave") }, {
            val who = name.ifEmpty { tx("روی تلویزیون", "On the TV") }
            if (why == Lock.Why.APP) label().let { tx("$who: «$it» باز شود؟", "$who: may “$it” be opened?") } else tx("$who: کمی بیشتر تلویزیون ببیند؟", "$who: some more TV?")
        })
        /** For the others who were asked. */
        fun calls(name: String) = Note("call", true, { tx("$it: $name زنگ می‌زند", "$it: $name is calling") }, { tx("لازم نیست تو هم زنگ بزنی.", "You don’t need to call as well.") })
        fun seen(m: VoiceMail.Mail) = Note("seen", false, { tx("$it: پیامت دیده شد", "$it: your message was seen") }, {
            if (m.text.isNotEmpty()) "«${m.text.take(80)}${if (m.text.length > 80) "…" else ""}»" else if (m.video) tx("پیام تصویری‌ات را دیدند.", "They watched your video message.") else tx("پیام صوتی‌ات را شنیدند.", "They heard your voice message.")
        })
        /** [there]: it was on the TV. */
        fun missed(r: Reminders.Reminder, there: Boolean) = Note("missed-${r.id}".take(64), true, { tx("$it: یادآور دیده نشد", "$it: a reminder was not seen") }, {
            if (there) tx("«${r.text}» نیم ساعت است روی تلویزیون است و کسی «دیدم» را نزده.", "“${r.text}” has been on the TV for half an hour, and nobody pressed “Got it”.")
            else tx("«${r.text}» روی تلویزیون نیامد. شاید تلویزیون خاموش است.", "“${r.text}” did not come on the TV. It may be off.")
        })

        /** As a person says it: «۲۵ دقیقه», «۲ ساعت و ۱۰ دقیقه», «۳ روز»; "25 minutes", "2 h 10 min", "3 days". */
        fun lasted(ms: Long): String {
            val m = maxOf(1L, (ms + 30_000) / 60_000); val h = m / 60
            fun n(v: Long) = Names.digits(v)
            return when {
                m < 60 -> tx("${n(m)} دقیقه", "${n(m)} ${if (m == 1L) "minute" else "minutes"}") // fa
                h >= 48 -> tx("${n((h + 12) / 24)} روز", "${n((h + 12) / 24)} days")
                m % 60 == 0L || h >= 10 -> ((m + 30) / 60).let { tx("${n(it)} ساعت", "${n(it)} ${if (it == 1L) "hour" else "hours"}") } // fa
                else -> tx("${n(h)} ساعت و ${n(m % 60)} دقیقه", "${n(h)} h ${n(m % 60)} min")
            }
        }
    }
}

/**
 * The phones that want news of this box, and what is on its way to them. [post] sends one and says what the service answered, and throws where it was
 * not reached. A phone is kept only once its service took a push from here.
 */
class Pushes(stored: String?, private val save: (String) -> Unit, private val now: () -> Long, private val elapsed: () -> Long, private val post: (Push.Send) -> Int) {
    private class Due(val phone: String, val note: Note, val until: Long) { var at = 0L; var rest = 15_000L }
    private var subs = emptyList<Push.Sub>()
    private val queue = ArrayList<Due>()
    /** Another number with each change of who is told, and how. */
    @Volatile var n = 0
        private set

    init {
        runCatching { JSONArray(stored ?: "[]").let { a -> subs = (0 until a.length()).mapNotNull { a.getJSONObject(it).let { o -> Push.read(o.getString("phone"), o, o.getString("lang")) } } } }
    }

    @Synchronized fun has(phone: String) = subs.any { it.phone == phone }

    @Synchronized private fun put(all: List<Push.Sub>) {
        subs = all; n++
        save(JSONArray(all.map { it.json() }).toString())
        queue.removeAll { d -> all.none { it.phone == d.phone } }
    }

    /** Up to 18 seconds: its first push is its proof. */
    fun add(s: Push.Sub): String? {
        if (synchronized(this) { subs.size >= MAX && !has(s.phone) }) return tx("بیشتر از ${Names.digits(MAX)} گوشی نمی‌شود", "There can be no more than ${Names.digits(MAX)} phones")
        val said = CompletableFuture<Int>()
        thread(name = "push", isDaemon = true) { said.complete(runCatching { post(Push.send(s, Note.HELLO, now())) }.getOrDefault(0)) }
        val status = try { said.get(18, TimeUnit.SECONDS) } catch (e: TimeoutException) { 0 }
        if (status == 0) return tx("باکس به سرویس اعلان این گوشی نرسید. کمی بعد دوباره بزن.", "The box couldn’t reach this phone’s notification service. Try again in a moment.")
        if (status !in 200..299) return tx("سرویس اعلان این گوشی قبول نکرد ($status). خبرها را خاموش کن و دوباره روشن کن.", "This phone’s notification service refused ($status). Turn the news off and on again.")
        // a phone that was paired anew is another one here, with the same address there
        synchronized(this) { put(subs.filter { it.phone != s.phone && it.endpoint != s.endpoint } + s) }
        return null
    }

    @Synchronized fun remove(phone: String) { if (has(phone)) put(subs.filter { it.phone != phone }) }
    /** Whoever is not paired any more is told nothing. */
    @Synchronized fun only(phones: Collection<String>) { if (subs.any { it.phone !in phones }) put(subs.filter { it.phone in phones }) }
    /** The language that phone speaks now. */
    @Synchronized fun speaks(phone: String, lang: String) { if (subs.any { it.phone == phone && it.lang != lang }) put(subs.map { if (it.phone == phone) it.speaking(lang) else it }) }

    /** [note] for each of them, for somebody else to send. */
    fun ready(note: Note): List<Push.Send> = synchronized(this) { subs }.map { Push.send(it, note, now()) }

    /** To all of them, or to those of [whom]. What an earlier one of its kind still had to say is out of date. */
    @Synchronized fun tell(note: Note, whom: (String) -> Boolean = { true }) {
        for (s in subs) if (whom(s.phone)) { queue.removeAll { it.phone == s.phone && it.note.tag == note.tag }; queue += Due(s.phone, note, elapsed() + TRIES) }
    }

    /** For somebody who waits before the TV: at this moment, to those of [whom]. Which phones' services took it within [wait] ms; the others are tried again as with all news. */
    fun atOnce(note: Note, whom: (String) -> Boolean, wait: Long = 10_000): Set<String> {
        val those = synchronized(this) { subs.filter { whom(it.phone) }.also { all -> queue.removeAll { d -> d.note.tag == note.tag && all.any { it.phone == d.phone } } } }
        val end = System.nanoTime() + wait * 1_000_000
        val said = those.map { s -> s to CompletableFuture<Int>().also { f -> thread(name = "push", isDaemon = true) { f.complete(runCatching { post(Push.send(s, note, now())) }.getOrDefault(0)) } } }
        val took = said.filter { (_, f) -> try { f.get(maxOf(1L, end - System.nanoTime()), TimeUnit.NANOSECONDS) in 200..299 } catch (e: TimeoutException) { false } }.map { it.first.phone }.toSet()
        tell(note) { p -> p !in took && those.any { it.phone == p } }
        return took
    }

    /** Asked every few seconds: sends what is due. The internet may have only just come back, so what was not taken is tried again for some hours. */
    fun work() {
        for (d in synchronized(this) { queue.filter { it.at <= elapsed() } }) {
            val s = synchronized(this) { subs.firstOrNull { it.phone == d.phone }.takeIf { d in queue } } ?: continue
            val status = try { post(Push.send(s, d.note, now())) } catch (e: InterruptedException) { throw e } catch (e: Exception) { 0 }
            synchronized(this) {
                if (status == 404 || status == 410) put(subs.filter { it.endpoint != s.endpoint })             // that phone wants none any more
                else if ((status == 0 || status == 429 || status >= 500) && elapsed() + d.rest < d.until) { d.at = elapsed() + d.rest; d.rest = minOf(d.rest * 2, 600_000L) }
                else { queue -= d }
            }
        }
    }

    companion object {
        /** As many as the relay takes. */
        const val MAX = 20
        private const val TRIES = 3 * 3_600_000L
    }
}

/** What the relay was last asked to do should this box fall silent, and whether it is to be asked anew. */
class Watch(private val elapsed: () -> Long) {
    /** [line]: the greeting it was after, as a relay that was started anew has forgotten it all. [after]: the silence it waits; 0: it is not to watch. [whom] and [clock]: another number, other pushes. */
    data class Ask(val line: Int, val after: Long, val whom: Int, val clock: Long)
    private var asked: Ask? = null
    private var at = 0L
    private var failed: Ask? = null
    /** It told the phones that the box is gone, which was so for this long, and they do not know yet that it is back. */
    @Volatile var gone: Long? = null

    @Synchronized fun due(a: Ask): Boolean = if (a == asked) elapsed() - at >= AGAIN else a != failed || elapsed() - at >= 30_000

    /** It took it. [told]: so long ago it told the phones; null: it did not. */
    @Synchronized fun took(a: Ask, told: Long?) {
        if (told != null) gone = told + (asked?.after?.takeIf { it > 0 } ?: AFTER)
        asked = a; failed = null; at = elapsed()
    }
    @Synchronized fun missed(a: Ask) { asked = null; failed = a; at = elapsed() }

    /** Since this greeting it has said whether it had told the phones. */
    @Synchronized fun knows(line: Int) = asked?.line == line
    /** It is there, and yet nothing could be left with it. */
    val failing: Boolean
        @Synchronized get() = failed != null

    companion object {
        const val AFTER = 600_000L
        /** A box may be long over a restart, and one that never comes back from it is told of too. */
        const val RESTARTS = 1_200_000L
        /** The signatures it holds are good for twenty hours ([Push]). */
        private const val AGAIN = 4 * 3_600_000L
    }
}
