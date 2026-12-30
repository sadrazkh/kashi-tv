package ir.kashi.tv

import ir.kashi.tv.BackupFile.HEAD
import ir.kashi.tv.BackupFile.RECORD
import ir.kashi.tv.BackupFile.TAG
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.file.Files
import kotlin.random.Random

class BackupTest {
    private val code = "1234567890123456"
    private fun locked(b: ByteArray) = ByteArrayOutputStream().also { out -> BackupFile.Out(out, code).use { it.write(b) } }.toByteArray()
    private fun open(b: ByteArray, by: String = code) = BackupFile.In(ByteArrayInputStream(b), b.size.toLong(), by).readBytes()
    private fun trouble(what: String, says: Words, f: () -> Unit) = try { f(); fail("$what went through") } catch (e: BackupFile.Trouble) { assertEquals(what, says.fa, e.message) }

    // ---- the lock

    @Test fun whatGoesInComesOut() {
        for (n in listOf(0, 1, RECORD - 1, RECORD, RECORD + 1, 2 * RECORD)) {
            val b = Random(n).nextBytes(n); val f = locked(b)
            assertEquals(HEAD + n + maxOf(1, (n + RECORD - 1) / RECORD) * TAG, f.size)
            assertArrayEquals("$n bytes", b, open(f))
        }
        // written byte by byte it is the same, and a file is never the same twice
        val b = "کاشی".toByteArray(); val f = ByteArrayOutputStream().also { out -> BackupFile.Out(out, code).use { o -> b.forEach { o.write(it.toInt()) } } }.toByteArray()
        assertArrayEquals(b, open(f)); assertFalse(f.contentEquals(locked(b)))
        assertFalse("nothing of it can be read", String(f, Charsets.ISO_8859_1).contains(String(b, Charsets.ISO_8859_1)))
    }

    @Test fun theCode() {
        val all = List(200) { BackupFile.newCode() }
        assertTrue(all.all { Regex("\\d{16}").matches(it) }); assertEquals(200, all.toSet().size); assertEquals(('0'..'9').toSet(), all.joinToString("").toSet())
        for (typed in listOf("1234 5678 9012 3456", "۱۲۳۴ ۵۶۷۸ ۹۰۱۲ ۳۴۵۶", "\u200f١٢٣٤٥٦٧٨٩٠١٢٣٤٥٦\n", "1234-5678-9012-3456")) assertEquals(code, BackupFile.digits(typed))
        val f = locked(ByteArray(9))
        trouble("a wrong one", BackupFile.WRONG) { open(f, "1234567890123457") }
        for (short in listOf("", "123456789012345", "12345678901234567")) trouble("«$short»", BackupFile.CODE) { open(f, short) }
    }

    @Test fun nothingInItCanBeAnother() {
        val b = Random(1).nextBytes(2 * RECORD + 100); val f = locked(b); val one = RECORD + TAG
        fun part(i: Int) = f.copyOfRange(HEAD + i * one, minOf(f.size, HEAD + (i + 1) * one))
        val head = f.copyOf(HEAD)
        fun changed(at: Int) = f.clone().also { it[at] = (it[at] + 1).toByte() }
        assertArrayEquals(b, open(head + part(0) + part(1) + part(2)))
        trouble("cut off in a record", BackupFile.BROKEN) { open(f.copyOf(f.size - 1)) }
        trouble("without the last record", BackupFile.BROKEN) { open(head + part(0) + part(1)) }
        trouble("without one in the middle", BackupFile.BROKEN) { open(head + part(0) + part(2)) }
        trouble("without the first", BackupFile.WRONG) { open(head + part(1) + part(2)) }
        trouble("two swapped", BackupFile.WRONG) { open(head + part(1) + part(0) + part(2)) }
        trouble("one twice", BackupFile.BROKEN) { open(head + part(0) + part(0) + part(1) + part(2)) }
        trouble("something added", BackupFile.BROKEN) { open(f + ByteArray(40)) }
        trouble("the last record twice", BackupFile.BROKEN) { open(f + part(2)) }
        trouble("a byte in the first record", BackupFile.WRONG) { open(changed(HEAD + 5)) }
        trouble("a byte in the last", BackupFile.BROKEN) { open(changed(f.size - 30)) }
        trouble("the salt", BackupFile.WRONG) { open(changed(HEAD - 1)) }
        trouble("the rounds", BackupFile.WRONG) { open(changed(9)) }
        val other = locked(b); trouble("a record of another backup with the same code", BackupFile.BROKEN) { open(head + part(0) + other.copyOfRange(HEAD + one, HEAD + 2 * one) + part(2)) }
    }

    /** All of these are told before the box works for seconds at a key. */
    @Test fun whatIsNoBackupAndWhatIsFromLater() {
        val f = locked(ByteArray(3)); val began = System.nanoTime()
        for (b in listOf(ByteArray(0), ByteArray(500), "PK".toByteArray() + ByteArray(90), f.copyOf(HEAD), f.copyOf(HEAD + TAG - 1))) trouble("${b.size} bytes", BackupFile.NOT_ONE) { open(b) }
        trouble("another format", BackupFile.NEWER) { open(f.clone().also { it[5] = 2 }) }; trouble("a much later one", BackupFile.NEWER) { open(f.clone().also { it[5] = -1 }) }
        trouble("format nothing", BackupFile.NOT_ONE) { open(f.clone().also { it[5] = 0 }) }
        for (rounds in listOf(0, -1, 1, 599_999, Int.MAX_VALUE)) trouble("$rounds rounds", BackupFile.BROKEN) { open(f.clone().also { ByteBuffer.wrap(it).putInt(6, rounds) }) }
        assertTrue((System.nanoTime() - began) / 1_000_000 < 200)
    }

    @Test fun theTroubleInBothLanguages() {
        val e = runCatching { open(ByteArray(500)) }.exceptionOrNull()!!
        assertEquals(BackupFile.NOT_ONE.fa, e.message); assertEquals("This file is not a Kashi backup", Tongue.speaking(Tongue.EN) { e.message })
    }

    // ---- what is in it

    private val key = "PRIVATE " + "KEY-----"
    private val pem = "-----BEGIN CERTIFICATE-----\nAAEC\n-----END CERTIFICATE-----\n-----BEGIN $key\nAAEC\n-----END $key\n"
    private val print = "ae4b3280e56e2faf83f414a6e3dabe9d5fbe18976544c05fed121accb85b53fc"
    private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 1, 2, 3)
    private fun <T> folder(f: (File) -> T): T { val d = Files.createTempDirectory("backup").toFile(); return try { f(d) } finally { d.deleteRecursively() } }
    private fun packed(what: String, rest: ByteArray = ByteArray(0)) = what.toByteArray().let { ByteBuffer.allocate(4).putInt(it.size).array() + it + rest }
    private fun read(b: ByteArray, mine: String = "0.12.0") = folder { BackupWhat.read(ByteArrayInputStream(b), it, mine) }

    private val devices = """{"devices":[{"id":"1","name":"مامان","hash":"aa","since":5}],"invitations":[]}"""
    private val box: Map<String, Map<String, *>> = mapOf(
        "kashi" to mapOf("theme" to 8, "letters" to 2, "restAfter" to 10, "again" to false, "wasOn" to "{}", "daily" to "[]", "vpnWanted" to true, "tiles" to "[{},{}]", "reminders" to "[{}]", "devices" to devices, "secret" to "s", "relay" to "https://r.example", "relayKey" to "k",
            "clock" to "{}", "start" to "{}", "inFront" to true, "lookedForNew" to 5L, "updateLater" to 5L, "vpnBack" to "a", "films" to "[]", "had" to setOf("keys"), "backupAt" to 5L),
        "irnetfree" to mapOf("servers" to "[{},{},{}]", "everConnected" to true, "updateCheckedAt" to 7L, "notifAsked" to true),
        "library" to mapOf("favorites" to "[\"a\"]", "folder:a" to 2, "auto" to false), "recorder" to mapOf("budget" to 5_000_000_000L, "folder" to "content://x"),
        "supplemental-guides" to mapOf("list" to "https://g.example", "due0" to 9L),
        "wifi" to mapOf("nets" to "[\"home\"]"), "care" to mapOf("phones" to "[\"endpoint\"]", "news" to "{}", "sleeps" to "yes"), "record_index" to mapOf("x" to "y"), "source_health" to mapOf("z" to 1L),
        "one-of-the-next-version" to mapOf("a" to 1.5f, "b" to setOf("ب", "پ"), "c" to Long.MIN_VALUE, "d" to "«\"\\\n\u2028»"))

    @Test fun whatIsTakenAndWhatStays() = folder { d ->
        val mine = File(d, "link.pem").also { it.writeText(pem) }; val photo = File(d, "17.jpg").also { it.writeBytes(jpeg) }
        val files = linkedMapOf(BackupWhat.PEM to mine, "photos/17.jpg" to photo)
        val what = BackupWhat.of("0.12.0", 77, "X96", box, listOf("a.b" to "فیلیمو", "c.d" to "نماوا"), files)
        for (word in listOf("wifi", "nets", "home", "care", "endpoint", "news", "sleeps", "record_index", "source_health", "clock", "inFront", "vpnBack", "content://", "due0", "updateCheckedAt", "keys")) assertFalse(word, "\"$word" in what.toString())
        val b = ByteArrayOutputStream().also { BackupWhat.write(it, what, files.values) }.toByteArray(); val to = File(d, "to").also { it.mkdirs() }
        val back = BackupWhat.read(ByteArrayInputStream(b), to, "0.12.0")
        assertEquals(mapOf(
            "kashi" to box.getValue("kashi").filterKeys { it in setOf("theme", "letters", "restAfter", "again", "daily", "vpnWanted", "tiles", "reminders", "devices", "secret", "relay", "relayKey") },
            "irnetfree" to mapOf("servers" to "[{},{},{}]", "everConnected" to true), "library" to box["library"], "recorder" to mapOf("budget" to 5_000_000_000L),
            "supplemental-guides" to mapOf("list" to "https://g.example"), "one-of-the-next-version" to box["one-of-the-next-version"]), BackupWhat.prefs(back))
        assertEquals("the same once more, from the file it is kept in", BackupWhat.prefs(back), BackupWhat.prefs(JSONObject(File(to, BackupWhat.WHAT).readText())))
        assertEquals(pem, File(to, "link.pem").readText()); assertArrayEquals(jpeg, File(to, "photos/17.jpg").readBytes())

        val a = BackupWhat.about(back, setOf("a.b"))
        assertEquals(listOf(77L, "0.12.0", "X96", 2, 1, 3, 1), listOf(a.getLong("at"), a.getString("version"), a.getString("model"), a.getInt("tiles"), a.getInt("reminders"), a.getInt("servers"), a.getInt("photos")))
        assertEquals("[\"مامان\"]", a.getJSONArray("phones").toString()); val gone = a.getJSONArray("missing"); assertEquals(listOf(1, "c.d", "نماوا"), listOf(gone.length(), gone.getJSONObject(0).getString("pkg"), gone.getJSONObject(0).getString("name")))
        assertEquals("https://r.example/b/${Away.idOf("s")}/", a.getString("away")); assertEquals(print, BackupWhat.print(File(to, "link.pem").readBytes()))
        // changed while it is written: then there is none
        photo.appendText("x"); assertTrue(runCatching { BackupWhat.write(ByteArrayOutputStream(), what, files.values) }.isFailure)
    }

    @Test fun theBoxItComesTo() {
        val mine = mapOf("theme" to 3, "clock" to "c", "films" to "f", "secret" to "mine", "youngest" to "x")
        assertEquals(mapOf("clock" to "c", "films" to "f", "theme" to 8, "secret" to "s"), BackupWhat.placed("kashi", mine, mapOf("theme" to 8, "secret" to "s")))
        assertEquals("what the old box never had goes", mapOf("clock" to "c", "films" to "f"), BackupWhat.placed("kashi", mine, null))
        // done twice it is the same
        // the packs of channels go along, and are fetched at once where they are others than this box had
        val list = mapOf("etag" to "e", "next" to 5L, "generation" to 3, "packs" to setOf("europe")); val hers = mapOf("packs" to setOf("world", "europe"))
        assertEquals(mapOf("generation" to 3) + hers, BackupWhat.placed("satellite-list-v1", list, hers)); assertEquals(list, BackupWhat.placed("satellite-list-v1", list, mapOf("packs" to setOf("europe"))))
        assertEquals(mapOf("generation" to 3), BackupWhat.placed("satellite-list-v1", list, null)); assertEquals(false, BackupWhat.stays("satellite-list-v1", "packs"))
        val once = BackupWhat.placed("kashi", mine, mapOf("theme" to 8)); assertEquals(once, BackupWhat.placed("kashi", once, mapOf("theme" to 8)))
    }

    @Test fun thePhoneThatAskedStaysIn() {
        val what = JSONObject().put("prefs", JSONObject().put("kashi", JSONObject().put("devices", JSONArray(listOf("s", devices))))); val by = Pairing.Device("2", "صدرا", "bb", 9)
        repeat(2) { BackupWhat.keep(what, by) }
        assertEquals(listOf("مامان", "صدرا"), Pairing(BackupWhat.prefs(what)["kashi"]!!["devices"] as String, {}).devices().map { it.name })
        val none = JSONObject().put("prefs", JSONObject()); BackupWhat.keep(none, by); assertEquals(listOf(by), Pairing(BackupWhat.prefs(none)["kashi"]!!["devices"] as String, {}).devices())
    }

    private fun what(prefs: String = "{}", files: String = "[]", version: String = "\"0.12.0\"") = """{"version":$version,"at":1,"model":"x","prefs":$prefs,"apps":[],"files":$files}"""

    @Test fun nothingOfAStrangersFileIsTakenAsItIs() {
        read(packed(what())); val broken = BackupFile.BROKEN
        for (v in listOf("0.12.1", "0.13.0", "1.0.0", "0.13.0-beta")) trouble(v, BackupFile.NEWER) { read(packed(what(version = "\"$v\""))) }
        for (v in listOf("0.11.0", "0.12.0-beta", "0.1.0")) read(packed(what(version = "\"$v\"")))
        for (v in listOf("\"\"", "\"x\"", "12", "null", "\"0.12.0\\n\"", "\"99999999999.0.0\"")) trouble("version $v", broken) { read(packed(what(version = v))) }

        for (name in listOf("../link.pem", "photos/../../shared_prefs/kashi.xml", "photos/1.png", "photos/x.jpg", "photos/", "/1.jpg", "1.jpg", "adbkey", "photos\\\\1.jpg", "what.json", ""))
            trouble("a file «$name»", broken) { read(packed(what(files = """[["$name",5]]"""), jpeg)) }
        for (size in listOf("0", "-1", "\"5\"", "null", "99999999999999", "6", "4")) trouble("$size bytes", broken) { read(packed(what(files = """[["photos/1.jpg",$size]]"""), jpeg)) }
        read(packed(what(files = """[["photos/1.jpg",5]]"""), jpeg))
        trouble("one name twice", broken) { read(packed(what(files = """[["photos/1.jpg",5],["photos/1.jpg",5]]"""), jpeg + jpeg)) }
        trouble("no picture", broken) { read(packed(what(files = """[["photos/1.jpg",5]]"""), ByteArray(5))) }
        trouble("too many", broken) { read(packed(what(files = JSONArray(List(5_001) { listOf("photos/$it.jpg", 5) }).toString()))) }
        trouble("no certificate", broken) { read(packed(what(files = """[["link.pem",5]]"""), jpeg)) }
        trouble("a certificate with no key", broken) { val b = pem.substringBefore("-----BEGIN PRIV").toByteArray(); read(packed(what(files = """[["link.pem",${b.size}]]"""), b)) }
        trouble("more behind it", broken) { read(packed(what(), ByteArray(1))) }

        for (p in listOf("""{"../x":{}}""", """{"a/b":{}}""", """{"":{}}""", """{"kashi":[]}""", "[]", "null", """{"kashi":{"theme":["s","8"]}}""", """{"kashi":{"devices":["i","8"]}}""", """{"kashi":{"theme":["i","x"]}}""",
            """{"kashi":{"theme":["i",8]}}""", """{"kashi":{"theme":["i"]}}""", """{"kashi":{"theme":8}}""", """{"kashi":{"vpnWanted":["b","yes"]}}""", """{"irnetfree":{"servers":["l","1"]}}""", """{"new":{"a":["x","1"]}}""", """{"new":{"a":["S",[1]]}}"""))
            trouble("settings $p", broken) { read(packed(what(p))) }
        // what never goes along is not taken from anybody who put it there
        assertEquals(mapOf("kashi" to mapOf("theme" to 8)), BackupWhat.prefs(read(packed(what("""{"wifi":{"nets":["s","x"]},"care":{"phones":["s","x"]},"kashi":{"theme":["i","8"],"films":["s","x"],"clock":["i","1"]}}""")))))

        for (b in listOf(ByteArray(0), ByteArray(3), ByteBuffer.allocate(4).putInt(-1).array(), ByteBuffer.allocate(4).putInt(Int.MAX_VALUE).array(), packed("{}").copyOf(5), packed("no JSON"), packed("{\"a\":" + "[".repeat(200_000)), packed("[]")))
            trouble("${b.size} bytes", broken) { read(b) }
        assertNull(BackupWhat.print("x".toByteArray())); assertNull(BackupWhat.print(pem.replace("AAEC", "").toByteArray()))
    }

    /** Settings are kept by three programs in this APK, and each may get new ones. What is no text has to be named in BackupWhat, or a backup with it cannot be made. */
    @Test fun everySettingIsKnownByItsKind() {
        val kinds = mapOf("Int" to 'i', "Long" to 'l', "Boolean" to 'b', "Float" to 'f', "StringSet" to 'S'); val files = listOf("kashi", "irnetfree", "appearance", "library", "playlist", "recorder", "supplemental-guides", "sports", "tracks-v1", "live_record_defaults", "satellite-list-v1")
        val ofFilesThatStay = setOf("intl", "domestic", "persiana", "satellite", "reviewed", "last", "stickyStreak", "stickyRestartAt", "due")
        val found = listOf("src/main/java", "../live/src/main/java", "../../live/app/src/main/java", "../../vpn/android/app/src/main/java").map(::File).onEach { assertTrue("$it", it.isDirectory) }
            .flatMap { it.walk().filter { f -> f.extension == "kt" }.toList() }.flatMap { it.readLines() }.filter { "edit()" in it }
            .flatMap { l -> Regex("put(Int|Long|Boolean|Float|StringSet)\\(\"([^\"]+)\"").findAll(l).map { it.groupValues[2].replace(Regex("\\$\\w+"), "1") to kinds.getValue(it.groupValues[1]) }.toList() }.toSet()
        assertTrue("$found", found.size > 15)
        assertEquals("say in BackupWhat what these are", emptyList<Any>(), found.filterNot { (key, kind) -> key in ofFilesThatStay || files.any { BackupWhat.stays(it, key) || BackupWhat.kind(it, key) == kind } })
    }
}
