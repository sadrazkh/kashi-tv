package ir.kashi.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.concurrent.thread

/** The TV has one language and every phone its own (Words.kt). */
class TongueTest {
    private val box = ApiTest().box
    private val pairing = Pairing(null, {})
    private val api = Api(box, pairing, Reminders(null) {}, QuickLinks(null, {}))
    private val phone = pairing.run { open(); pair(code.value!!, "a")!! }

    private fun choose(language: String, asker: String?, token: String? = phone) = api.handle("POST", "/api/language",
        if (asker == null) emptyMap() else mapOf("lang" to asker), token, JSONObject().put("lang", language).toString().toByteArray())
    private fun json(r: Api.Reply) = JSONObject(String(r.body, Charsets.UTF_8))
    private fun onTv(language: String, what: () -> Unit) { val was = Tongue.tv.value; Tongue.tv.value = language; try { what() } finally { Tongue.tv.value = was } }
    private fun persian(s: String) = s.any { it in '\u0600'..'\u06ff' }

    @Test fun aPhoneIsAnsweredInTheLanguageItAsksIn() {
        fun said(asker: String?) = json(choose("de", asker)).getString("error")
        assertEquals("The request could not be read", said("en"))
        for (asker in listOf(null, "fa", "de", "")) assertEquals("$asker", "درخواست خوانا نبود", said(asker))
        onTv(Tongue.EN) { assertEquals("an older phone beside a TV in English", "درخواست خوانا نبود", said(null)) }
        assertNull("nobody is left on this thread", Tongue.now)
        val file = api.installFile("guess", ByteArray(0).inputStream(), 0, "en")
        assertEquals(401, file.status); assertFalse(persian(json(file).getString("error")))
    }

    @Test fun theTvsLanguageIsKeptAndABadOneRefused() {
        fun now() = json(api.handle("GET", "/api/state", emptyMap(), phone, ByteArray(0))).getString("lang")
        assertEquals("fa", now())
        assertEquals(200, choose("en", null).status); assertEquals("en", box.language); assertEquals("en", now())
        for (bad in listOf("de", "", "EN", "system")) { assertEquals(bad, 400, choose(bad, "en").status); assertEquals(bad, "en", now()) }
        assertEquals("a stranger", 401, choose("fa", null, "guess").status); assertEquals("en", now())
        assertEquals(200, choose("fa", "en").status); assertEquals("fa", now())
    }

    @Test fun wordsAreSaidToWhoeverReadsThem() {
        val w = Words("سلام", "Hello")
        assertEquals("سلام", "$w"); assertEquals("Hello", Tongue.speaking(Tongue.EN) { "$w" })
        onTv(Tongue.EN) {
            assertEquals("Hello", "$w"); assertEquals("سلام", Tongue.speaking(Tongue.FA) { "$w" })
            assertEquals("to who sits before the TV", "Hello", Tongue.speaking(Tongue.FA) { Tongue.speaking(null) { "$w" } })
        }
        var there = ""; var handed = ""
        Tongue.speaking(Tongue.EN) { val who = Tongue.now; thread { there = "$w"; handed = Tongue.speaking(who) { "$w" } }.join() }
        assertEquals("another thread knows nothing of it", "سلام", there); assertEquals("Hello", handed)
        runCatching { Tongue.speaking<Unit>(Tongue.EN) { throw IllegalStateException() } }; assertNull(Tongue.now)
    }

    @Test fun aSentenceThatIsKeptIsHeardInBoth() {
        fun opens(on: String) = tx("«$on» باز می‌شود", "Opening “$on”").let { tx("«$on» نصب نیست", "“$on” is not on the TV") }
        val want = Words("«الف» نصب نیست", "“الف” is not on the TV"); var times = 0
        for (lang in Tongue.ALL + null) assertEquals("$lang", want, Tongue.speaking(lang) { Tongue.both { times++; opens("الف") } })
        assertEquals("it is done once each time", 3, times); assertNull(Tongue.both { tx("خوب", "Fine"); null })
        // on another thread, and by one who listens too
        fun there(what: () -> String): String { var said = ""; val task = Tongue.handed { said = what() }; thread { task() }.join(); return said }
        Tongue.speaking(Tongue.EN) {
            assertEquals(want, Tongue.both { there { opens("الف") } }); assertEquals(want, Tongue.both { Tongue.both { there { opens("الف") } }.toString() })
            assertEquals("kept in both already", want, Tongue.both { "$want" })
        }
        assertEquals("one that nobody has a twin of stays as it is", Words("timeout", "timeout"), Tongue.both { opens("الف"); "timeout" })
        runCatching { Tongue.both { throw IllegalStateException() } }; assertEquals("سلام", tx("سلام", "Hello"))
    }

    @Test fun kashisOwnTilesHaveANameInBoth() {
        val renamed = Tile.filmsTile.copy(label = "سینما"); val all = listOf(Tile.filmsTile, Tile.liveTile, renamed)
        assertEquals(listOf("فیلم‌ها", "کاشی لایو", "سینما"), all.map { it.shown })
        Tongue.speaking(Tongue.EN) {
            assertEquals(listOf("Films", "Kashi Live", "سینما"), all.map { it.shown })
            // what a phone in English sends back when it moves a tile
            assertEquals("kept as it was", all, Tile.parseList(Tile.listJson(all.map { it.copy(label = it.shown) })))
        }
    }

    @Test fun whatTheShellFoundOutComesAsACode() {
        for (n in NoWifi.values()) { assertEquals(n, NoWifi.of(n.name)); assertTrue(persian(n.said.fa)); assertFalse(persian(n.said.en)) }
        assertEquals("from another version", NoWifi.OTHER, NoWifi.of("رمز درست نبود"))
    }

    @Test fun aServerWithoutAName() = Tongue.speaking(Tongue.EN) {
        assertEquals("Server ${Names.digits(3)}", Discreet.server("203.0.113.7", "203.0.113.7", 3).name)
        assertEquals("Subscription ${Names.digits(2)}", Discreet.sub("panel.example.com", 2))
        assertEquals("a name is a name", "خانه", Discreet.sub("خانه", 2))
    }
}
