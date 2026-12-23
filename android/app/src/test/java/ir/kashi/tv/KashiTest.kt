package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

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

    @Test fun links() {
        assertTrue(Links.allowed("https://youtu.be/abc?t=1"))
        for (u in listOf("javascript:1", "intent://x", "file:///a", "https://", "https://a b")) assertFalse(u, Links.allowed(u))
        assertTrue(Links.isYoutube("https://www.youtube.com/watch?v=1"))
        assertFalse(Links.isYoutube("https://youtube.com.evil.ir/watch"))
    }
}

class ApiTest {
    private val asked = ArrayList<String>()
    private val box = object : Box {
        override fun state() = JSONObject()
        override fun key(k: Key) = true.also { asked += "key $k" }
        override fun type(text: String) = true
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
        override fun setup(what: String) = true
    }
    private val pairing = Pairing(null, {})
    private val api = Api(box, pairing)
    private fun post(path: String, token: String?, vararg kv: Pair<String, Any>) =
        api.handle("POST", path, emptyMap(), token, JSONObject(kv.toMap()).toString()).status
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
        for (p in listOf("/api/tiles", "/api/vpn/import", "/api/vpn/bypass", "/api/setup", "/api/devices/remove")) assertEquals(p, 403, post(p, family))
        assertEquals(listOf("vpn true", "vpn false"), asked)
    }

    @Test fun badRequests() {
        val t = phone("a")
        assertEquals(400, api.handle("POST", "/api/key", emptyMap(), t, "{").status)
        assertEquals(400, post("/api/key", t, "key" to "power"))
        assertEquals(400, post("/api/link", t, "url" to "file:///etc"))
        assertEquals(404, post("/api/nothing", t))
        assertNotNull(pairing.device(t))
    }
}

class WebServerTest {
    @Test fun homeAddressesOnly() {
        for (ip in listOf("192.168.1.7", "10.0.0.2", "172.20.1.1", "127.0.0.1", "fe80::1", "fd00::1")) assertTrue(ip, WebServer.isHome(ip))
        for (ip in listOf("8.8.8.8", "172.32.0.1", "2001:db8::1", "", null)) assertFalse("$ip", WebServer.isHome(ip))
    }
}
