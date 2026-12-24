package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import fi.iki.elonen.NanoHTTPD
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.util.Base64
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class PairingTest {
    private var saved: String? = null
    private fun pairing(stored: String? = null) = Pairing(stored, { saved = it }, { 1L })

    @Test fun nothingPairsWhileTheTvShowsNoCode() {
        val p = pairing()
        assertNull(p.pair("123456", "a"))
        p.open(); val code = p.code.value!!; p.close()
        assertNull(p.pair(code, "a"))
    }

    @Test fun theFirstPhoneIsTheOwnerAndTheCodeWorksOnce() {
        val p = pairing()
        p.open(); val code = p.code.value!!
        val t1 = p.pair(code, "صدرا")!!
        assertTrue(p.device(t1)!!.owner)
        assertNull(p.pair(code, "b"))
        p.open()
        assertFalse(p.device(p.pair(p.code.value!!, "مامان‌بزرگ")!!)!!.owner)
        assertFalse(saved!!.contains(t1))                       // only the hash is kept
        assertEquals("صدرا", pairing(saved).device(t1)!!.name)  // and it outlives a restart
    }

    @Test fun fiveWrongGuessesChangeTheCode() {
        val p = pairing()
        p.open(); val code = p.code.value!!
        val wrong = if (code == "100000") "100001" else "100000"
        repeat(Pairing.MAX_MISSES) { assertNull(p.pair(wrong, "x")) }
        assertFalse(p.code.value == code && p.pair(code, "x") != null)
    }

    @Test fun theOwnersPhoneComesBackAfterTheAddressChanged() {
        val p = pairing()
        p.open(); val old = p.device(p.pair(p.code.value!!, "صدرا"))!!
        p.open(); p.makeNextOwner()
        val back = p.device(p.pair(p.code.value!!, "صدرا"))!!
        assertTrue(back.owner)
        assertFalse(p.remove(back.id, back))                    // not the phone in the hand
        assertTrue(p.remove(old.id, back))
        p.open()                                                // and it was for that one phone only
        assertFalse(p.device(p.pair(p.code.value!!, "b"))!!.owner)
    }
}

class VpnKeeperTest {
    private val now = VpnKeeper.Now(wanted = true, ready = true, up = false, networkForMs = 5_000, clockOk = true, sinceTryMs = 1_000_000, tries = 0)

    @Test fun afterAPowerCut() {
        assertEquals(VpnKeeper.Step.WAIT_NETWORK, VpnKeeper.next(now.copy(networkForMs = null)))
        assertEquals(VpnKeeper.Step.WAIT_CLOCK, VpnKeeper.next(now.copy(clockOk = false)))
        assertEquals(VpnKeeper.Step.CONNECT, VpnKeeper.next(now.copy(clockOk = false, networkForMs = VpnKeeper.CLOCK_WAIT_MS)))
        assertEquals(VpnKeeper.Step.CONNECT, VpnKeeper.next(now))
    }

    @Test fun leavesItAlone() {
        for (n in listOf(now.copy(wanted = false), now.copy(ready = false), now.copy(up = true), now.copy(tries = 1, sinceTryMs = 14_999)))
            assertEquals(VpnKeeper.Step.NOTHING, VpnKeeper.next(n))
    }
}

class BypassTest {
    @Test fun eachMode() {
        assertEquals("disallow" to listOf("a"), Bypass.set("off", listOf("old"), "a", true))
        assertEquals("disallow" to listOf("b"), Bypass.set("disallow", listOf("a", "b"), "a", false))
        assertEquals("allow" to listOf("b"), Bypass.set("allow", listOf("a", "b"), "a", true))
        for (mode in listOf("off", "allow", "disallow")) {
            val (m, l) = Bypass.set(mode, listOf("b", "c"), "a", true)
            assertTrue(mode, Bypass.has(m, l, "a"))
        }
    }
}

class TileTest {
    @Test fun refusesWhatIsNotATile() {
        fun list(vararg o: JSONObject) = Tile.parseList(JSONArray(o.toList()))
        val app = JSONObject().put("kind", "app").put("label", "یوتیوب").put("target", "yt").put("color", 8)
        assertEquals(listOf(Tile("app", "یوتیوب", "yt", 2)), list(app))
        assertNull(list(app, JSONObject(app.toString()).put("label", " ")))
        assertNull(list(JSONObject(app.toString()).put("kind", "link").put("target", "intent:#Intent;end")))
        assertNull(list(*Array(Tile.MAX + 1) { app }))
    }

    @Test fun aTileGoesWithItsApp() {
        val tiles = listOf(Tile(Tile.APP, "یوتیوب", "com.google.android.youtube.tv", 0), Tile(Tile.APP, "VLC", "org.videolan.vlc", 1), Tile(Tile.PHOTOS, "عکس‌ها", "photos", 2))
        assertEquals(tiles, Tile.there(tiles, null))                 // not known yet
        assertEquals(listOf("org.videolan.vlc", "photos"), Tile.there(tiles, listOf("org.videolan.vlc" to "VLC")).map { it.target })
        assertEquals(listOf(0, 6, 3), tiles.map { it.symbol })
    }

    @Test fun links() {
        assertTrue(Links.allowed("https://youtu.be/abc?t=1"))
        for (u in listOf("javascript:1", "intent://x", "file:///a", "https://", "https://a b")) assertFalse(u, Links.allowed(u))
        assertTrue(Links.isYoutube("https://www.youtube.com/watch?v=1"))
        assertFalse(Links.isYoutube("https://youtube.com.evil.ir/watch"))
    }
}

class ApiTest {
    private val asked = ArrayList<String>()
    val box = object : Box {
        override var theme = Api.DEFAULT_THEME
        override fun state() = JSONObject()
        override fun key(k: Key) = true.also { asked += "key $k" }
        override fun type(text: String) = true
        override fun tap(x: Double, y: Double) = true.also { asked += "tap $x $y" }
        override fun screen(after: Long, field: Int, ms: Long) = Box.Look(JSONObject().put("n", after + 1).put("ms", ms), byteArrayOf(-1, 10, 7))
        override fun autoUpdate(on: Boolean) { asked += "auto $on" }
        override fun apps() = JSONArray()
        override fun icon(pkg: String): ByteArray? = null
        override fun openApp(pkg: String): String? = null
        override fun openLink(url: String): String? = null
        override fun vpn(on: Boolean): String? = null.also { asked += "vpn $on" }
        override fun vpnImport(text: String) = true
        override fun vpnBypass(pkg: String, bypass: Boolean) {}
        override fun tiles() = emptyList<Tile>()
        override fun saveTiles(tiles: List<Tile>) {}
        override fun message(from: String, text: String) { asked += "$from: $text" }
        override fun setup(what: String): String? = null
        override fun vpnUp(seconds: Int) = vpnWorks
        override fun install(url: String): String? = null
        override fun update(): String? = null
        override fun installFile(apk: InputStream, size: Long): String? = null.also { asked += "install ${apk.readBytes().size}" }
        override fun photos() = listOf("1.jpg")
        override fun photo(name: String, small: Boolean): ByteArray? = null
        override fun addPhoto(jpeg: ByteArray): String? = null.also { asked += "photo ${jpeg.size}" }
        override fun removePhoto(name: String) = true
        override fun showPhotos(): String? = null
        override fun away(url: String, key: String): String? = null.also { asked += "away $url" }
        override fun clock() = 20_000L to 600
    }
    private var vpnWorks = true
    private val pairing = Pairing(null, {})
    private val links = QuickLinks(null, {})
    private val api = Api(box, pairing, Reminders(null) {}, links)
    private fun send(path: String, token: String?, vararg kv: Pair<String, Any>) =
        api.handle("POST", path, emptyMap(), token, JSONObject(kv.toMap()).toString().toByteArray())
    private fun post(path: String, token: String?, vararg kv: Pair<String, Any>) = send(path, token, *kv).status
    private fun phone(name: String): String { pairing.open(); return pairing.pair(pairing.code.value!!, name)!! }

    @Test fun aStrangerGetsNothing() {
        assertEquals(401, post("/api/key", null, "key" to "ok"))
        assertEquals(401, post("/api/key", "guess", "key" to "ok"))
        assertEquals(403, post("/api/pair", null, "code" to "123456"))
        assertTrue(asked.isEmpty())
    }

    @Test fun theFamilyCanTurnTheVpnOnAndOnlyTheOwnerOff() {
        val owner = phone("صدرا"); val family = phone("مامان‌بزرگ")
        assertEquals(200, post("/api/vpn", family, "on" to true))
        assertEquals(403, post("/api/vpn", family, "on" to false))
        assertEquals(200, post("/api/vpn", owner, "on" to false))
        for (p in listOf("/api/tiles", "/api/vpn/import", "/api/vpn/bypass", "/api/setup", "/api/devices/remove", "/api/install", "/api/away", "/api/links", "/api/reminders", "/api/photo")) assertEquals(p, 403, post(p, family))
        assertEquals(403, api.installFile(family, ByteArrayInputStream(ByteArray(3)), 3).status)
        assertEquals(listOf("vpn true", "vpn false"), asked)
    }

    @Test fun theThemeIsSharedAndOnlyTheOwnerCanChangeIt() {
        val owner = phone("صدرا"); val family = phone("خانواده")
        fun active(): Int {
            val response = api.handle("GET", "/api/state", emptyMap(), family, ByteArray(0))
            return JSONObject(String(response.body)).getInt("theme")
        }
        assertEquals(9, active())
        for (id in 9 downTo 1) {
            assertEquals(200, post("/api/theme", owner, "theme" to id))
            assertEquals(id, active())
        }
        assertEquals(401, post("/api/theme", null, "theme" to 4))
        assertEquals(403, post("/api/theme", family, "theme" to 4))
        assertEquals(400, post("/api/theme", owner))
        for (bad in listOf(0, -1, 10, 2.5, 4294967298L, "4", true, JSONObject.NULL)) {
            assertEquals(400, post("/api/theme", owner, "theme" to bad))
        }
        assertEquals(1, active())
    }

    @Test fun aFingerOnThePictureAndTheWaitForTheNextOne() {
        val family = phone("مامان‌بزرگ").let { phone("b") }
        assertEquals(200, post("/api/tap", family, "x" to 0.5, "y" to 1))
        assertEquals(listOf("tap 0.5 1.0"), asked.toList())
        assertEquals(400, post("/api/tap", family, "x" to 1.5, "y" to 0))
        assertEquals(400, post("/api/tap", family, "x" to 0.5))
        fun look(vararg q: Pair<String, String>) = api.handle("GET", "/api/screen", mapOf(*q), family, ByteArray(0)).let { JSONObject(String(it.body)) }
        assertEquals(8, look("after" to "7").getInt("n"))
        assertTrue(look("far" to "1").getLong("ms") < look().getLong("ms"))
        assertEquals("/woH", look().getString("jpeg"))
        // as the phones ask for it: one line about it, and the picture as it is
        val raw = api.handle("GET", "/api/screen", mapOf("after" to "7", "raw" to "1"), family, ByteArray(0)).body
        val end = raw.indexOf(10)
        assertEquals(8, JSONObject(String(raw, 0, end)).getInt("n"))
        assertArrayEquals(byteArrayOf(-1, 10, 7), raw.copyOfRange(end + 1, raw.size))
        assertEquals(403, post("/api/update/auto", family, "on" to false))
    }

    @Test fun whatIsANewerVersion() {
        assertTrue(Installer.isNewer("0.3.0", "0.2.9"))
        assertTrue(Installer.isNewer("0.3.0", "0.3.0-beta.1"))
        assertFalse(Installer.isNewer("0.3.0", "0.3.0"))
        assertFalse(Installer.isNewer("0.2.9", "0.3.0-beta.1"))
    }

    @Test fun aOneTapLinkNeedsNoPhoneAndDoesOnlyItsOwn() {
        val owner = phone("صدرا")
        val steps = JSONArray(listOf(JSONObject().put("kind", "vpn"), JSONObject().put("kind", "message").put("value", "سلام")))
        val r = api.handle("POST", "/api/links", emptyMap(), owner, JSONObject().put("label", "سلام").put("steps", steps).put("once", true).toString().toByteArray())
        val code = JSONObject(String(r.body)).getString("code")
        assertEquals(200, api.handle("GET", "/api/go", mapOf("c" to code), null, ByteArray(0)).status)
        assertTrue(asked.isEmpty())                                  // looking at it does nothing: messengers open links by themselves
        vpnWorks = false; assertEquals(409, post("/api/go", null, "c" to code)); assertEquals(listOf("vpn true"), asked)
        vpnWorks = true; assertEquals(200, post("/api/go", null, "c" to code)); assertEquals("صدرا: سلام", asked.last())
        assertEquals(404, post("/api/go", null, "c" to code))        // once
        assertEquals(404, post("/api/go", null, "c" to ""))
    }

    @Test fun badRequests() {
        val t = phone("a")
        assertEquals(400, api.handle("POST", "/api/key", emptyMap(), t, "{".toByteArray()).status)
        assertEquals(400, post("/api/key", t, "key" to "power"))
        assertEquals(400, post("/api/link", t, "url" to "file:///etc"))
        assertEquals(404, post("/api/nothing", t))
        assertEquals(400, post("/api/away", t, "url" to "http://relay.example.com", "key" to "k"))
        assertEquals(200, post("/api/away", t, "url" to "https://relay.example.com/", "key" to "k"))
        assertEquals("away https://relay.example.com", asked.last())
        assertNotNull(pairing.device(t))
    }
}

class QuickLinksTest {
    private var saved: String? = null
    private var now = 1_000L
    private fun links() = QuickLinks(saved, { saved = it }, { now })
    private fun steps(vararg s: Pair<String, String>) = JSONArray(s.map { JSONObject().put("kind", it.first).put("value", it.second) })

    @Test fun aLinkLivesAsLongAsItWasGiven() {
        val once = links().add("اخبار", steps("vpn" to "", "link" to "https://a.ir"), 1, true, "صدرا")!!
        val l = links()                                            // it outlives a restart
        assertEquals(listOf(Step("vpn", ""), Step("link", "https://a.ir")), l.find(once.code)!!.steps)
        l.used(l.find(once.code)!!)
        assertNull(l.find(once.code))
        val day = l.add("x", steps("photos" to ""), 1, false, "")!!
        l.used(day); assertNotNull(l.find(day.code))
        now += 86_400_001; assertNull(l.find(day.code))
        assertNull(l.find(null)); assertNull(l.find(""))
    }

    @Test fun refusesWhatIsNotAStep() {
        for (bad in listOf(steps(), steps("link" to "intent://x"), steps("app" to ""), steps("install" to "https://a.ir/a.apk"), steps("vpn" to "", "vpn" to "", "vpn" to "", "vpn" to "")))
            assertNull(bad.toString(), links().add("x", bad, 7, false, ""))
        assertNull(links().add(" ", steps("vpn" to ""), 7, false, ""))
    }
}

class RemindersTest {
    private var saved: String? = null
    private fun one(time: String, text: String = "قرص", id: String = "") = JSONObject().put("time", time).put("text", text).put("id", id)

    @Test fun onceADayAtItsTime() {
        val r = Reminders(null) { saved = it }
        assertTrue(r.put(JSONArray(listOf(one("09:00"), one("21:30", "قطره"))), 100, 600))     // it is ten o'clock
        assertNull(r.due(100, 600))                                 // nine was an hour before this one was made
        assertNull(r.due(100, 1289))
        assertEquals("قطره", r.due(100, 1290)!!.text)
        assertNull(r.due(100, 1291))
        assertEquals("قرص", r.due(101, 540 + Reminders.LATE)!!.text)  // the box was off at nine
        assertNull(r.due(102, 541 + Reminders.LATE))                // too late to be of use
        r.seen(r.due(102, 1290)!!.id, 7)
        assertEquals(7L, Reminders(saved) {}.json(102).getJSONObject(1).getLong("seen"))
    }

    @Test fun refusesWhatIsNotOne() {
        val r = Reminders(null) {}
        for (t in listOf("24:00", "9:00", "", "09:60")) assertFalse(t, r.put(JSONArray(listOf(one(t))), 1, 1))
        assertFalse(r.put(JSONArray(listOf(one("09:00", " "))), 1, 1))
        assertFalse(r.put(null, 1, 1))
    }
}

class AwayTest {
    /** A relay with one request waiting. */
    private class Relay : NanoHTTPD("127.0.0.1", 0) {
        val answers = LinkedBlockingQueue<JSONObject>()
        val asks = LinkedBlockingQueue<JSONObject>()
        override fun serve(s: IHTTPSession): Response {
            val body = ByteArray(s.headers["content-length"]!!.toInt()).also { java.io.DataInputStream(s.inputStream).readFully(it) }
            if (s.headers["authorization"] != "Bearer key") return newFixedLengthResponse(Response.Status.UNAUTHORIZED, "text/plain", "")
            val out = when (s.uri) {
                "/box/hello" -> JSONObject().put("box", Away.idOf(s.headers["x-box"]!!))
                "/box/poll" -> JSONObject().put("asks", JSONArray(listOfNotNull(asks.poll())))
                else -> { answers.add(JSONObject(String(body, Charsets.UTF_8))); JSONObject() }
            }
            return newFixedLengthResponse(Response.Status.OK, "application/json", out.toString())
        }
    }

    @Test fun answersThePhonesOfAnotherCity() {
        val relay = Relay().apply { start(5_000, true) }
        try {
            val pairing = Pairing(null, {}); pairing.open()
            val code = pairing.code.value!!
            val api = Api(ApiTest().box, pairing, Reminders(null) {}, QuickLinks(null, {}))
            val away = Away(api, "s".repeat(64)); val place = Away.Place("http://127.0.0.1:${relay.listeningPort}", "key")
            assertNull(away.check(place))
            assertNotNull(away.check(place.copy(key = "other")))
            fun ask(id: String, method: String, path: String, token: String, body: JSONObject): JSONObject {
                relay.asks.add(JSONObject().put("id", id).put("method", method).put("path", path).put("query", JSONObject()).put("token", token)
                    .put("body", Base64.getEncoder().encodeToString(body.toString().toByteArray())))
                away.wait(place)
                return relay.answers.poll(5, TimeUnit.SECONDS)!!
            }
            assertEquals(403, ask("1", "POST", "/api/pair", "", JSONObject().put("code", code)).getInt("status"))   // only before the TV
            val token = pairing.pair(code, "صدرا")!!
            val r = ask("2", "POST", "/api/message", token, JSONObject().put("text", "سلام"))
            assertEquals("2", r.getString("id")); assertEquals(200, r.getInt("status"))
            assertEquals(401, ask("3", "GET", "/api/state", "guess", JSONObject()).getInt("status"))
            assertTrue(away.up)
        } finally { relay.stop() }
    }

    @Test fun neverInTheClearOverTheInternet() {
        for (u in listOf("https://relay.ir", "http://192.168.1.5:8080")) assertTrue(u, Away.allowed(u))
        for (u in listOf("http://relay.ir", "http://8.8.8.8", "https://a.ir/?x", "ftp://a", "")) assertFalse(u, Away.allowed(u))
    }
}

class WebServerTest {
    @Test fun homeAddressesOnly() {
        for (ip in listOf("192.168.1.7", "10.0.0.2", "172.20.1.1", "127.0.0.1", "fe80::1", "fd00::1")) assertTrue(ip, WebServer.isHome(ip))
        for (ip in listOf("8.8.8.8", "172.32.0.1", "2001:db8::1", "", null)) assertFalse("$ip", WebServer.isHome(ip))
    }
}
