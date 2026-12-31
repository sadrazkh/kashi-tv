package ir.kashi.tv

import android.net.wifi.WifiConfiguration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WifiTest {
    private fun seen(ssid: String, dbm: Int, caps: String = "[WPA2-PSK-CCMP][ESS]") = WifiNets.Seen(ssid, caps, dbm)

    /** As Android's own InformationElementUtilTest has them, from 9 to 14. */
    @Test fun howANetIsLocked() {
        for (c in listOf("[WPA2-PSK-CCMP][ESS]", "[WPA-PSK-CCMP+TKIP][WPA2-PSK-CCMP+TKIP][RSN-PSK-CCMP+TKIP]", "[WPA2-PSK-CCMP][RSN-PSK+SAE-CCMP]", "[WPA-PSK-CCMP+TKIP][WPS]"))
            assertEquals(c, WifiConfiguration.SECURITY_TYPE_PSK, WifiNets.kind(c))
        for (c in listOf("[RSN-SAE+FT/SAE-CCMP]", "[RSN-SAE+SAE_EXT_KEY-CCMP]")) assertEquals(c, WifiConfiguration.SECURITY_TYPE_SAE, WifiNets.kind(c))
        for (c in listOf("", "[ESS]", "[ESS][WPS]", "[RSN-OWE_TRANSITION-CCMP][ESS]")) assertEquals(c, WifiConfiguration.SECURITY_TYPE_OPEN, WifiNets.kind(c))
        assertEquals(WifiConfiguration.SECURITY_TYPE_OWE, WifiNets.kind("[RSN-OWE-CCMP]"))
        for (c in listOf("[WPA2-EAP/SHA1-CCMP+TKIP][RSN-EAP/SHA1-CCMP+TKIP][MFPR]", "[WEP][ESS]", "[RSN-?-CCMP+TKIP]", "[WAPI-WAPI-PSK-SMS4]")) assertNull(c, WifiNets.kind(c))
    }

    @Test fun eachNetOnceTheStrongestFirst() {
        val a = WifiNets.list(listOf(seen("خانه", -80), seen("", -30), seen("Cafe", -70, "[ESS]"), seen("خانه", -50), seen("\u0000\u0000", -30), seen("\uFFFD", -30),
            seen("Office", -20, "[WPA2-EAP-CCMP][ESS]"), seen("<unknown ssid>", -30)), setOf("خانه" to true, "Cafe" to true))
        assertEquals(2, a.length())
        val home = a.getJSONObject(0); val cafe = a.getJSONObject(1)
        assertEquals("خانه", home.getString("ssid")); assertEquals(4, home.getInt("level")); assertTrue(home.getBoolean("lock")); assertTrue(home.getBoolean("known"))
        // one of this name that had a password is not this one
        assertEquals("Cafe", cafe.getString("ssid")); assertEquals(2, cafe.getInt("level")); assertFalse(cafe.getBoolean("lock")); assertFalse(cafe.getBoolean("known"))
    }

    @Test fun levels() = assertEquals(listOf(0, 0, 0, 1, 2, 3, 4, 4), listOf(-120, -100, -89, -88, -77, -66, -55, -20).map { WifiNets.level(it) })

    @Test fun namesAndPasswords() {
        assertEquals("a\"b", WifiNets.name("\"a\"b\""))
        for (n in listOf(null, "", "\"", "\"\"", "<unknown ssid>", "d8aed8a7")) assertEquals("", WifiNets.name(n))
        assertEquals("\"12345678\"", WifiNets.key("۱۲۳۴٥٦۷8"))
        assertEquals("\"it's \$(me)\"", WifiNets.key("it's \$(me)"))
        assertEquals("ab".repeat(32), WifiNets.key("ab".repeat(32)))
    }

    /** The question goes to the shell user's helper as one line of its input, and is in no command. */
    @Test fun nothingInANameOrAPasswordIsMoreThanThat() {
        assertTrue(WifiNets.fits("x'; reboot; '", "`reboot` \$(reboot) \" \\ |"))
        for ((ssid, pass) in listOf("a\nb" to "", "a" to "1234567\n{\"ssid\":\"b\"}", "a\u0000" to "", "a" to "\u007f", "" to "12345678", "ا".repeat(17) to "")) assertFalse(ssid, WifiNets.fits(ssid, pass))
        val q = JSONObject().put("ssid", "x'; reboot; '").put("pass", "\"\\ \u2028").toString()
        assertFalse(q.contains('\n')); assertEquals("\"\\ \u2028", JSONObject(q).getString("pass"))
    }

    // ---- the nets it was given, and the way back onto one

    @Test fun theNewestOfTheGivenNetsIsTheFirst() {
        val saves = ArrayList<String>()
        val g = GivenNets(null, saves::add)
        g.add("home", "12345678"); g.add("cafe", ""); g.add("home", "")
        assertEquals(listOf("home" to "12345678", "cafe" to ""), g.all().map { it.ssid to it.pass })       // no password given: the known one was right
        g.add("home", "12345678"); assertEquals("nothing new, nothing written", 3, saves.size)
        g.add("home", "another one"); assertEquals("another one", g.pass("home")); assertEquals("", g.pass("elsewhere"))
        assertTrue(g.has("home", true)); assertFalse("an open one of this name is another net", g.has("home", false)); assertTrue(g.has("cafe", false))
        assertEquals("after a power cut", g.all().map { it.ssid to it.pass }, GivenNets(saves.last()) {}.all().map { it.ssid to it.pass })
        g.remove("cafe"); g.remove("nowhere"); assertEquals(listOf("home"), g.all().map { it.ssid }); assertFalse(saves.last().contains("cafe"))
        for (i in 1..20) g.add("n$i", "password$i")
        assertEquals((20 downTo 13).map { "n$it" }, g.all().map { it.ssid })
        for (bad in listOf("", "{", "{}")) assertTrue(GivenNets(bad) {}.all().isEmpty())
        assertFalse("${g.all().first()}".contains("password20"))
    }

    @Test fun itHelpsOnlyABoxThatIsOnNothingAndEverMoreSeldom() {
        val k = WifiKeeper()
        assertFalse(k.due(1_000, up = false, busy = false)); assertFalse(k.due(25_999, up = false, busy = false)); assertTrue(k.due(26_000, up = false, busy = false))
        k.tried(40_000)
        assertFalse(k.due(89_999, up = false, busy = false)); assertTrue(k.due(90_000, up = false, busy = false))
        assertFalse("somebody is setting it", k.due(91_000, up = false, busy = true)); assertFalse("and then it waits anew", k.due(92_000, up = false, busy = false))
        assertFalse(k.due(900_000, up = true, busy = false)); assertFalse(k.due(900_001, up = false, busy = false)); assertTrue("it was up: as at first", k.due(925_001, up = false, busy = false))
        val m = WifiKeeper(); var now = 0L; m.due(now, up = false, busy = false); val rounds = List(5) { while (!m.due(now, up = false, busy = false)) now += 1_000; m.long.also { m.tried(now) } to now / 1_000 }
        assertEquals("Android asks on the TV only once it is no modem that is starting too", listOf(false to 25L, false to 75L, false to 175L, true to 375L, true to 775L), rounds)
        m.due(now, up = true, busy = false); assertFalse("and anew after each time it was up", m.long)
        assertEquals(listOf(25L, 50L, 100L, 200L, 400L, 600L, 600L), listOf(0, 1, 2, 3, 4, 5, 500).map { WifiKeeper.pause(it) / 1_000 })
    }

    @Test fun theStrongestInReachThenTheNewest() {
        val given = listOf("new", "old", "older", "away")
        assertEquals(listOf("older", "new", "old", "of the TV"), WifiKeeper.order(given, listOf("of the TV" to 2, "old" to 2, "new" to 2, "older" to 4)))
        assertTrue(WifiKeeper.order(given, emptyList()).isEmpty())
        assertEquals("it cannot look around", listOf("new", "old", "older"), WifiKeeper.order(given, null))
    }

    // ---- with a phone

    @Test fun aCameraReadsTheNet() {
        assertEquals("WIFI:T:WPA;S:AndroidShare_1234;P:abcdef0123;;", Hotspot.qrText(Net("AndroidShare_1234", "abcdef0123")))
        assertEquals("WIFI:T:WPA;S:a\\;b\\,c;P:\\\\\\:\\\"x;;", Hotspot.qrText(Net("a;b,c", "\\:\"x")))
    }

    private fun ask(d: Door, path: String, code: String, ssid: String = "", pass: String = "") = d.answer(path, JSONObject().put("code", code).put("ssid", ssid).put("pass", pass))
    private fun door() = Door().apply { open(JSONArray().put(JSONObject().put("ssid", "home").put("lock", true).put("known", false)).put(JSONObject().put("ssid", "cafe").put("lock", false).put("known", false)), null) }

    @Test fun nothingWithoutTheCodeOnTheTv() {
        val d = door(); val code = d.code
        assertTrue(code.matches(Regex("\\d{6}")))
        repeat(4) { val a = ask(d, "/look", "1"); assertTrue(a.getBoolean("code")); assertFalse(a.has("nets")) }
        assertTrue(ask(d, "/look", "").has("error")); assertEquals("no code is no guess", code, d.code)
        assertTrue(ask(d, "/join", "1", "home", "12345678").has("error")); assertNull(d.got)
        assertFalse("five wrong ones: another", d.code == code); assertTrue(ask(d, "/look", code).has("error"))
        assertEquals("as a Persian keyboard writes it", 2, ask(d, "/look", d.code.map { '۰' + (it - '0') }.joinToString("").chunked(3).joinToString(" ")).getJSONArray("nets").length())
    }

    @Test fun onePhoneGivesOneNet() {
        val d = door()
        for ((ssid, pass) in listOf("home" to "", "home" to "1234567", "" to "12345678", "home" to "a".repeat(64))) assertTrue("$ssid $pass", ask(d, "/join", d.code, ssid, pass).has("error"))
        assertNull(d.got)
        assertTrue(ask(d, "/join", d.code, "home", "a wrong one").getBoolean("ok"))
        assertEquals("a wrong one", d.got?.pass)
        assertTrue("the box is on its way", ask(d, "/join", d.code, "cafe").has("error")); assertEquals("home", d.got?.ssid)
        val round = ask(d, "/look", d.code).getInt("round")
        d.open(JSONArray(), Words("رمز درست نبود", "The password was wrong")); assertNull(d.got)
        val a = ask(d, "/look", d.code)
        assertTrue(a.getInt("round") > round); assertEquals("رمز درست نبود", a.getString("said")); assertFalse("$a".contains("a wrong one"))
        assertTrue("one that was not seen", ask(d, "/join", d.code, "hidden").getBoolean("ok"))
    }

    @Test fun itsPageSpeaksAsTheTvDoes() {
        val fa = doorPage(); val en = Tongue.speaking(Tongue.EN) { doorPage() }
        assertTrue(fa.contains("<html lang=\"fa\" dir=\"rtl\">")); assertTrue(en.contains("<html lang=\"en\" dir=\"ltr\">"))
        assertEquals("", en.filter { it in '\u0600'..'\u06ff' }); assertEquals(fa.lines().size, en.lines().size)
        // a ' in a sentence would end the script's text there
        for (l in en.lines().filter { !it.startsWith("/*") }) assertEquals(l, 0, l.count { it == '\'' } % 2)
        val d = door(); d.open(JSONArray(), Words("رمز درست نبود", "The password was wrong"))
        Tongue.speaking(Tongue.EN) { assertEquals("The password was wrong", ask(d, "/look", d.code).getString("said")); assertEquals("", ask(d, "/look", "").getString("error").filter { it in '\u0600'..'\u06ff' }) }
    }

    @Test fun theKeyboardHasAllAPasswordMayBeMadeOf() {
        val all = (Keys.small + Keys.large + Keys.signs).onEach { assertEquals(it, Keys.COLUMNS, it.length) }.joinToString("").toSet()
        assertEquals("", (33..126).map { it.toChar() }.filter { it !in all }.joinToString(""))       // and the space, which has a key of its own
    }
}
