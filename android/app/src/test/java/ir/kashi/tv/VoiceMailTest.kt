package ir.kashi.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class VoiceMailTest {
    @get:Rule val tmp = TemporaryFolder()
    private val dir by lazy { File(tmp.root, "voice") }
    private val sane = 1_800_000_000_000L
    private var now = sane + 1_000
    private var up = 5_000L
    private var free = 10_000_000_000L
    private var told = 0
    private fun mail() = VoiceMail(dir, { now }, sane, { up }, { free }, { "خاموش" }).also { it.changed = { told++ } }

    private fun VoiceMail.all(phone: String = "me") = list(phone).getJSONArray("messages").let { a -> List(a.length()) { a.getJSONObject(it) } }
    private fun VoiceMail.states(phone: String = "me") = all(phone).joinToString(" ") { it.getString("state") }
    private fun VoiceMail.send(size: Int = 6, phone: String = "me", kind: String = "sound"): String {
        val id = begin(phone, "سارا", kind, size.toLong(), 3).getString("id"); assertEquals(size, piece(phone, id, 0, ByteArray(size)).getInt("got")); now += 10
        return id
    }
    private fun JSONObject.no() = getString("error").also { assertTrue(it.isNotBlank()) }

    @Test fun comesInPiecesAndIsSeen() {
        val m = mail(); val n = m.n
        val id = m.begin("me", "سارا", "video", 6, 42).also { assertEquals(0, it.getInt("got")) }.getString("id")
        assertNotEquals(n, m.n); assertNull("half of it is nothing to show", m.next(true)); assertEquals("coming", m.states())
        assertEquals(4, m.piece("me", id, 0, byteArrayOf(1, 2, 3, 4)).getInt("got"))
        assertEquals("not its place: it is said where", 4, m.piece("me", id, 2, byteArrayOf(9, 9)).getInt("got"))
        assertEquals(4, m.all()[0].getInt("got")); m.piece("me", id, 4, byteArrayOf(5, 6, 7)).no(); assertEquals(0, told)
        assertEquals(6, m.piece("me", id, 4, byteArrayOf(5, 6)).getInt("got")); assertEquals(1, told); assertEquals("asked for once more", 6, m.piece("me", id, 4, byteArrayOf(5, 6)).getInt("got")); assertEquals(1, told)
        assertEquals(listOf<Byte>(1, 2, 3, 4, 5, 6), m.file(id).readBytes().toList())
        val it = m.all()[0]; assertEquals("video waiting 42 6 0 0", listOf("kind", "state", "seconds", "size", "shown", "seen").joinToString(" ") { k -> it.get(k).toString() })
        assertEquals("why it waits is said", "خاموش", m.list("me").getString("why"))

        val next = m.next(false)!!; assertEquals(id, next.id); assertEquals("سارا", next.from); now += 50
        m.shown(id); val shown = m.all()[0].getLong("shown"); assertEquals(now, shown); assertEquals("there", m.states()); assertEquals("", m.list("me").getString("why"))
        now += 50; m.shown(id); assertEquals("the first time counts", shown, m.all()[0].getLong("shown"))
        assertNull("not over something else", m.next(false)); assertEquals("but where nothing is on", id, m.next(true)!!.id)
        m.seen(id); assertEquals(now, m.all()[0].getLong("seen")); assertEquals("seen", m.states()); assertNull(m.next(true))
        assertNull(m.again("me", id)); assertEquals("waiting 0 0", "${m.states()} ${m.all()[0].getLong("shown")} ${m.all()[0].getLong("seen")}"); assertEquals(2, told)
        m.shown(id); m.broken(id); m.seen(id); assertEquals("nobody has seen what this box cannot play", "broken", m.states()); assertNull(m.next(true))
        assertNull(m.remove("me", id)); assertEquals(3, told); assertFalse(m.file(id).exists()); assertEquals("", m.states()); assertNull(m.find(id))
    }

    @Test fun eachPhoneHasItsOwn() {
        val m = mail(); val id = m.send(); assertEquals("", m.states("other"))
        m.piece("other", id, 0, ByteArray(1)).no(); assertNotNull(m.again("other", id)); assertNotNull(m.remove("other", id)); assertEquals("waiting", m.states())
        for (bad in listOf("", "../list.json", "list.json", "0123456789abcdef")) { m.piece("me", bad, 0, ByteArray(1)).no(); assertNotNull(m.remove("me", bad)) }
        assertTrue(File(dir, "list.json").exists())
    }

    @Test fun oneAfterTheOther() {
        val m = mail(); val a = m.send(); val b = m.send(); val c = m.send()
        assertEquals(a, m.next(false)!!.id); m.shown(a); assertEquals("while the first was left there", b, m.next(false)!!.id); assertEquals(a, m.next(true)!!.id)
        m.wait(a); assertEquals("taken from somebody's eyes it comes first", a, m.next(false)!!.id); m.shown(a); m.seen(a); m.wait(a); assertEquals("not what was seen", b, m.next(false)!!.id)
        m.again("me", a); assertEquals("asked for again it is the last", listOf(b, c, a), List(3) { m.next(false)!!.id.also(m::seen) })
        assertEquals("the newest is on top", listOf(c, b, a), m.all().map { it.getString("id") })
    }

    @Test fun aWrittenOne() {
        val m = mail(); val id = m.write("me", "سارا", "سلام").getString("id"); now += 10; assertEquals(1, told); val it = m.all()[0]
        assertEquals("text waiting 0 سلام", listOf("kind", "state", "size", "text").joinToString(" ") { k -> it.get(k).toString() }); assertEquals("text", mail().all()[0].getString("kind")); assertEquals("سلام", mail().next(false)!!.text)
        val sound = m.send(); assertFalse(m.all()[0].has("text")); assertEquals("in the order they came", listOf(id, sound), List(2) { m.next(false)!!.id.also(m::seen) }); assertEquals(0, m.piece("me", id, 0, ByteArray(3)).getInt("got")); assertNull(m.again("me", id)); assertEquals(id, m.next(false)!!.id)
        repeat(VoiceMail.MANY - 2) { m.write("me", "", "x") }; m.write("me", "", "y").also { o -> assertFalse("the one that was seen made room", o.has("error")) }; m.write("me", "", "z").no()
    }

    @Test fun whatIsPressedDoesNotWaitForTheMemory() {
        val todo = ArrayList<() -> Unit>(); val d = File(tmp.root, "later"); fun box() = VoiceMail(d, { now }, sane, { up }, { free }, later = { todo += it })
        val m = box(); val a = m.write("me", "", "یک").getString("id"); val b = m.write("me", "", "دو").getString("id")
        m.shown(a); m.seen(a); assertEquals("written down nowhere yet", VoiceMail.State.WAITING, box().find(a)!!.state); assertEquals(VoiceMail.State.SEEN, m.find(a)!!.state)
        m.write("me", "", "سه"); assertEquals("with the next that cannot wait", VoiceMail.State.SEEN, box().find(a)!!.state)
        todo.forEach { it() }; assertEquals("and nothing older is written over it", 3, box().list("me").getJSONArray("messages").length()); assertEquals(VoiceMail.State.SEEN, box().find(a)!!.state)
        todo.clear(); m.seen(b); todo.single()(); assertEquals(VoiceMail.State.SEEN, box().find(b)!!.state)
    }

    @Test fun afterAPowerCut() {
        val m = mail(); val seen = m.send(); m.seen(seen); val there = m.send(); m.shown(there); val waits = m.send(); val gone = m.send(); val big = 5 * 1024 * 1024L
        val half = m.begin("me", "سارا", "video", big, 9).getString("id"); m.piece("me", half, 0, ByteArray(4_500_000)); m.file(gone).writeText("x"); File(dir, "0000").writeText("stray"); val n = m.n
        Thread.sleep(100)
        val after = mail(); assertEquals(listOf("coming", "seen", "there", "waiting"), after.all().map { it.getString("state") }.sorted())
        assertTrue("the phones look again", after.n > n); assertNull("cut short on the disk", after.find(gone)); assertFalse(File(dir, "0000").exists())
        assertEquals(there, after.next(true)!!.id); assertEquals(waits, after.next(false)!!.id)
        val got = after.all().first { it.getString("id") == half }.getLong("got"); assertEquals("its end may not have reached the disk", 4_500_000L - Films.MAX_PIECE, got)
        after.piece("me", half, got, ByteArray(4_000_000)); after.piece("me", half, got + 4_000_000, ByteArray((big - got - 4_000_000).toInt())); assertEquals("waiting", after.all().first { it.getString("id") == half }.getString("state"))
        File(dir, "list.json").writeText("{ broken"); assertEquals("notes nobody can read are no reason to fall", "", mail().states()); assertEquals(listOf("list.json"), dir.list()!!.toList())
    }

    @Test fun makesRoom() {
        val m = mail(); m.begin("me", "", "video", VoiceMail.MOST + 1, 0).no(); assertEquals("", m.states())
        free = 300_000_005; m.begin("me", "", "sound", 6, 0).no(); free = 10_000_000_000
        val first = m.send(); repeat(VoiceMail.MANY - 1) { m.send() }
        m.begin("me", "", "sound", 6, 0).no(); assertEquals("one nobody has seen is not given up", VoiceMail.MANY, m.all().size)
        m.seen(first); val more = m.send(); assertNull(m.find(first)); assertFalse(m.file(first).exists()); assertNotNull(m.find(more)); assertEquals(VoiceMail.MANY, m.all().size)
        // all together
        val k = VoiceMail(File(tmp.root, "k"), { now }, sane, { up }, { free }); val a = k.begin("me", "", "video", VoiceMail.MOST, 0).getString("id"); k.begin("me", "", "video", VoiceMail.MOST, 0)
        k.begin("me", "", "video", VoiceMail.MOST, 0).no(); assertNull(k.remove("me", a)); assertTrue(k.begin("me", "", "video", VoiceMail.MOST, 0).has("id"))
    }

    @Test fun whatIsOldGoes() {
        val m = mail(); val old = m.send(); val half = m.begin("me", "", "sound", 9, 0).getString("id")
        up += 3_500_000; m.sweep(); m.piece("me", half, 0, ByteArray(3)); up += 3_500_000; m.sweep(); assertNotNull("something came of it meanwhile", m.find(half))
        up += 200_000; m.sweep(); assertNull(m.find(half)); assertNotNull(m.find(old))
        now += 29L * 86_400_000; val new = m.send(); now += 2L * 86_400_000; m.sweep(); assertNull("a month", m.find(old)); assertNotNull(m.find(new))
        // a box wakes in the past after a power cut, and what is written down then is not from 1970
        now = 5_000; val then = m.send(); m.sweep(); assertNotNull(m.find(new)); now = sane + 40L * 86_400_000; m.sweep(); assertNotNull(m.find(then)); assertEquals(now, m.find(then)!!.at); assertNotNull(m.find(new))
    }

    @Test fun whenItWasSent() {
        val z = java.time.ZoneId.of("Europe/Madrid"); val t = java.time.ZonedDateTime.of(2026, 12, 30, 18, 5, 0, 0, z).toInstant().toEpochMilli()
        assertEquals("امروز ساعت ۱۸:۰۵", sentAt(t, t + 60_000, z)); assertEquals("a clock put back", "امروز ساعت ۱۸:۰۵", sentAt(t, t - 60_000, z))
        assertEquals("دیروز ساعت ۱۸:۰۵", sentAt(t, t + 6 * 3_600_000, z)); assertEquals("۳ روز پیش", sentAt(t, t + 3L * 86_400_000, z))
    }
}
