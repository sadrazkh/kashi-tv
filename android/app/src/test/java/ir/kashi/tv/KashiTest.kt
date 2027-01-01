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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class PairingTest {
    private var saved: String? = null
    private var now = 1L
    private fun pairing(stored: String? = null) = Pairing(stored, { saved = it }, { now })

    @Test fun nothingPairsWhileTheTvShowsNoCode() {
        val p = pairing()
        assertNull(p.pair("123456", "a"))
        p.open(); val code = p.code.value!!; p.close()
        assertNull(p.pair(code, "a"))
    }

    @Test fun theCodeWorksOnce() {
        val p = pairing()
        p.open(); val code = p.code.value!!
        val t = p.pair(code, "صدرا")!!
        assertNull(p.pair(code, "b"))
        assertFalse(saved!!.contains(t))                        // only the hash is kept
        assertEquals("صدرا", pairing(saved).device(t)!!.name)   // and it outlives a restart
    }

    @Test fun fiveWrongGuessesChangeTheCode() {
        val p = pairing()
        p.open(); val code = p.code.value!!
        val wrong = if (code == "100000") "100001" else "100000"
        repeat(Pairing.MAX_MISSES) { assertNull(p.pair(wrong, "x")) }
        assertFalse(p.code.value == code && p.pair(code, "x") != null)
    }

    @Test fun afterTwentyWrongGuessesTheTvShowsNoCodeAnyMore() {
        val p = pairing(); p.open()
        repeat(Pairing.MAX_GUESSES - 1) { assertNull(p.pair("000000", "x")); assertNotNull(p.code.value) }
        assertNull(p.pair("000000", "x")); assertNull(p.code.value); assertNull(p.pair("000000", "x"))
        p.open(); assertNull(p.pair("000000", "x")); assertNotNull(p.pair(p.code.value!!, "مامان"))
    }

    @Test fun aRemovedPhoneHasNoInvitationToComeBackBy() {
        val p = pairing(); fun phone(name: String): Pairing.Device { p.open(); return p.device(p.pair(p.code.value!!, name))!! }
        val a = phone("a"); val b = phone("b"); val code = p.invite(); assertFalse(p.remove("nobody", b)); assertNotNull(p.pair(code, "c"))
        val kept = p.invite(); assertTrue(p.remove(a.id, b)); assertNull(p.pair(kept, "a")); assertNull(pairing(saved).pair(kept, "a")); assertNotNull(p.pair(p.invite(), "d"))
    }

    @Test fun aPhoneIsRemovedByAnyOtherButNotByItself() {
        val p = pairing()
        fun phone(name: String): Pairing.Device { p.open(); return p.device(p.pair(p.code.value!!, name))!! }
        val a = phone("a"); val b = phone("b")
        assertFalse(p.remove(b.id, b))
        assertTrue(p.remove(a.id, b))
        assertEquals(listOf(b), p.devices())
    }

    @Test fun thePhonesOfAnOlderVersionAreStillPaired() {
        val token = "ab".repeat(32)
        val hash = java.security.MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        fun old(id: String, owner: Boolean, hash: String) = """{"id":"$id","name":"$id","owner":$owner,"hash":"$hash","since":5}"""
        val p = pairing("[" + old("manager", true, "00") + "," + old("family", false, hash) + "]")
        assertEquals("family", p.device(token)!!.id)
        p.invite()                                              // written anew, and read again
        assertEquals(listOf("manager", "family"), pairing(saved).devices().map { it.id })
        assertTrue(pairing("what is this?").devices().isEmpty())
    }

    @Test fun anInvitationPairsOnePhoneWithinADay() {
        val code = pairing().invite()
        assertTrue(Pairing.isInvitation(code))
        assertFalse(saved!!.contains(code))                     // it too is kept as its hash
        val p = pairing(saved)                                  // and outlives a restart
        val t = p.pair(code, "مامان")!!                         // the TV shows nothing
        assertEquals("مامان", pairing(saved).device(t)!!.name)
        assertNull(p.pair(code, "b")); assertNull(pairing(saved).pair(code, "b"))
        val late = p.invite(); now += 86_400_001
        assertNull(p.pair(late, "b"))
    }

    @Test fun onlySoManyInvitationsWaitAndTheOldestGoes() {
        val p = pairing()
        val codes = List(Pairing.MAX_INVITATIONS + 1) { p.invite() }
        assertNull(p.pair(codes.first(), "a"))
        for (c in codes.drop(1)) assertNotNull(p.pair(c, "a"))
    }

    @Test fun aWrongInvitationIsNoGuessAtTheTvsCode() {
        val p = pairing()
        p.open(); val code = p.code.value!!
        repeat(Pairing.MAX_MISSES * 2) { assertNull(p.pair("0".repeat(32), "x")) }
        assertNotNull(p.pair(p.invite(), "a"))
        assertEquals(code, p.code.value)                        // it is still there for the phone before the TV
        assertNotNull(p.pair(code, "b"))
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
        override var letters = 0
        override var language = Tongue.FA
        override fun state() = JSONObject()
        override fun key(k: Key) = true.also { asked += "key $k" }
        override fun type(text: String) = true
        override fun tap(x: Double, y: Double) = true.also { asked += "tap $x $y" }
        override fun screen(after: Long, field: Int, ms: Long) = Box.Look(JSONObject().put("n", after + 1).put("ms", ms), byteArrayOf(-1, 10, 7))
        override fun autoUpdate(on: Boolean) { asked += "auto $on" }
        override fun updateLater() { asked += "later" }
        override fun about() = JSONObject().put("model", "X96")
        override fun usage() = if (counts) JSONObject().put("today", "2027-01-10") else null
        override fun apps() = JSONArray()
        override fun icon(pkg: String): ByteArray? = null
        override fun openApp(pkg: String): String? = null.also { lets(pkg) }
        override val lock: Guard get() = guard
        override fun openLink(url: String): String? = null
        override fun vpn(on: Boolean): String? = null.also { asked += "vpn $on" }
        override fun vpnImport(text: String) = true
        override fun vpnBypass(pkg: String, bypass: Boolean) {}
        override fun tiles() = emptyList<Tile>()
        override fun saveTiles(tiles: List<Tile>) {}
        override fun message(from: String, text: String, ring: Boolean): String? = (if (tvFree) null else "روی تلویزیون نیامد").also { asked += "$from: $text" + if (ring) "!" else "" }
        override fun remind(r: Reminders.Reminder): String? = null.also { asked += "remind ${r.text}" }
        override fun setup(what: String): String? = null
        override fun access() = JSONObject().put("adb", "none")
        override fun now(what: String, ms: Long, pkg: String): String? = (if (pkg == "gone") "نیست" else null).also { asked += "now $what $ms $pkg" }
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
        override fun setClock(now: Long?, zone: String?) = (zone != "Mars").also { asked += "clock $now $zone" }
        override fun wifi() = JSONObject().put("on", true)
        override fun joinWifi(ssid: String, pass: String): String? = null.also { asked += "wifi $ssid $pass" }
        override fun laterWifi(ssid: String, pass: String): String? = null.also { asked += "later $ssid $pass" }
        override fun forgetWifi(ssid: String): String? = null.also { asked += "forget $ssid" }
        override val films = object : Shelf {
            override fun brief() = JSONObject()
            override fun all() = JSONObject().put("may", true)
            override fun link(url: String, keep: String, place: String) = JSONObject().put(if (url.endsWith("no")) "error" else "id", "x").also { asked += "bring $url $keep $place" }
            override fun begin(name: String, size: Long, keep: String, place: String, film: String) = JSONObject().put("id", "x").put("got", 0).also { asked += "new $name $size $keep $place$film" }
            override fun piece(id: String, at: Long, b: ByteArray) = JSONObject().put("got", at + b.size).also { asked += "piece $id $at ${b.size}" }
            override fun again(id: String): String? = null
            override fun keep(id: String, keep: String): String? = if (id == "x") null else "نیست"
            override fun remove(id: String): String? = null.also { asked += "remove $id" }
            override fun picture(id: String, place: String, path: String) = if (id == "x") byteArrayOf(1) else null
            override fun play(id: String, place: String, path: String, url: String, start: Boolean): String? = null.also { asked += "film $id$place$path$url $start" }
            override fun player(what: String, n: Long): String? = null.also { asked += "$what $n" }
            override fun files(place: String, path: String) = JSONObject().put("path", path)
            override fun removeFile(place: String, path: String): String? = null.also { asked += "delete $place $path" }
            override fun archive(from: Int, q: String, group: String) = JSONObject().put("total", 0).also { asked += "archive $from $q $group" }
            override fun archived(id: String) = if (id == "a:x") JSONObject().put("id", id) else null
            override fun poster(id: String) = if (id == "a:x") byteArrayOf(1) else null
            override fun archiveAt(url: String) = JSONObject().put(if (url.endsWith("no")) "error" else "name", "x").also { asked += "archive at $url" }
            override fun archiveAgain() = JSONObject().put("name", "x")
            override fun archiveKeep(id: String, season: Int) = (if (id == "a:x") JSONObject().put("added", 1) else JSONObject().put("error", "نیست")).also { asked += "archive keep $id $season" }
        }
        override fun vodAt(url: String): String? = (if (url.endsWith("no")) "نرسید" else null).also { asked += "vod $url" }
        override val live = object : Live {
            override fun groups() = JSONObject().put("groups", JSONArray())
            override fun channels(scope: String, q: String, from: Int) = (if (scope == "no") JSONObject().put("error", "نه") else JSONObject().put("more", false)).also { asked += "channels $scope $q $from" }
            override fun logo(id: String) = if (id == "x") byteArrayOf(1, 2) else null
            override fun programmes(id: String) = JSONObject().put("programmes", JSONArray())
            override fun now() = JSONObject().put("open", false)
            override fun play(id: String, scope: String, q: String): String? = (if (id == "gone") "نیست" else null).also { asked += "play $id $scope $q" }
            override fun act(what: String): String? = null.also { asked += "live $what" }
            override fun favourite(id: String, on: Boolean): String? = null.also { asked += "fav $id $on" }
        }
        override val youtube = object : YouTube {
            override fun all() = JSONObject().put("key", false)
            override fun search(q: String) = (if (q == "no") JSONObject().put("error", "نه").put("tv", true) else JSONObject().put("videos", JSONArray())).also { asked += "search $q" }
            override fun channel(id: String) = JSONObject().put("id", id)
            override fun picture(id: String) = if (id == "x") byteArrayOf(1, 2, 3) else null
            override fun play(id: String): String? = (if (id == "gone") "نیست" else null).also { asked += "watch $id" }
            override fun seen(title: String): String? = null
            override fun keep(id: String, on: Boolean): String? = (if (id == "gone") "نیست" else null).also { asked += "keep $id $on" }
            override fun mine(id: String, name: String, on: Boolean) = JSONObject().put("id", id).also { asked += "mine $id $name $on" }
            override fun mine(url: String) = JSONObject().put("id", "x").also { asked += "mine $url" }
            override fun key(key: String): String? = (if (key == "bad") "نه" else null).also { asked += "key set" }
        }
        override val servers = object : Servers {
            override fun now() = JSONObject().put("on", true)
            override fun list() = JSONObject().put("n", 1)
            override fun choose(id: String): String? = (if (id == "gone") "نیست" else null).also { asked += "choose $id" }
            override fun fastest(of: List<String>, only: Boolean): String? = null.also { asked += (if (only) "measure" else "fastest") + of }
            override fun favourite(id: String, on: Boolean): String? = (if (id == "gone") "نیست" else null).also { asked += "star $id $on" }
            override fun name(id: String, sub: String, name: String): String? = null.also { asked += "name $id$sub $name" }
            override fun self(on: Boolean) { asked += "self $on" }
            override fun add(text: String, from: String) = (if (text == "no") JSONObject().put("error", "نه") else JSONObject().put("added", 1)).also { asked += "add $text by $from" }
            override fun refresh(sub: String): String? = null.also { asked += "refresh $sub" }
            override fun remove(id: String, sub: String): String? = null.also { asked += "drop $id$sub" }
        }
        override val cabinet = object : Cabinet {
            private fun gone(o: Boolean): String? = if (o) "نیست" else null
            override fun brief() = JSONObject().put("n", 1).put("job", JSONObject.NULL)
            override fun list(place: String, path: String) = if (place == "gone") JSONObject().put("error", "نیست") else JSONObject().put("path", path)
            override fun find(place: String, q: String) = JSONObject().put("entries", JSONArray()).also { asked += "find $q in $place" }
            override fun folder(place: String, path: String, name: String): String? = gone(name.isEmpty()).also { asked += "folder $place/$path/$name" }
            override fun rename(place: String, path: String, name: String): String? = gone(name.isEmpty()).also { asked += "name $path $name" }
            override fun move(place: String, paths: List<String>, to: String, into: String, copy: Boolean): String? = null.also { asked += "move $place $paths $to/$into $copy" }
            override fun stop(): String? = null.also { asked += "stop" }
            override fun bin() = JSONObject().put("bin", JSONArray())
            override fun throwAway(place: String, paths: List<String>): String? = null.also { asked += "throw $place $paths" }
            override fun bringBack(ids: List<String>): String? = null.also { asked += "back $ids" }
            override fun empty(ids: List<String>): String? = null.also { asked += "empty $ids" }
            override fun begin(place: String, path: String, name: String, size: Long) = JSONObject().put("id", "f1").put("got", 0).also { asked += "new $place/$path/$name $size" }
            override fun piece(id: String, at: Long, b: ByteArray) = JSONObject().put("got", at + b.size)
            override fun take(place: String, path: String, at: Long) = if (path == "gone") null else byteArrayOf(at.toByte())
        }
        override val backup = object : Backup {
            override fun about() = JSONObject().put("at", 0)
            override fun make(photos: Boolean) = JSONObject().put("size", 3).put("code", "1").also { asked += "backup $photos" }
            override fun take(at: Long) = if (at < 3) byteArrayOf(1, 2, 3) else null
            override fun begin(size: Long): String? = null.also { asked += "backup of $size" }
            override fun piece(at: Long, b: ByteArray) = JSONObject().put("got", at + b.size)
            override fun open(code: String) = if (code == "bad") JSONObject().put("error", "نه") else JSONObject().put("phones", JSONArray())
            override fun restore(by: Pairing.Device) = JSONObject().put("print", "ab").also { asked += "restore by ${by.name}" }
        }
        override val care = object : Care {
            override fun brief() = JSONObject().put("n", 7).put("restart", true).put("sleep", false)
            override val awake = true
            override fun all(phone: String) = JSONObject().put("news", JSONArray()).put("push", phone == pushed)
            override fun push(to: Push.Sub): String? = (if (to.name == "no") "نه" else null).also { pushed = to.phone; asked += "news of ${to.name} in ${to.lang}" }
            override fun quiet(phone: String) { if (phone == pushed) pushed = ""; asked += "quiet" }
            override fun speaks(phone: String, language: String) { spoken = "$phone $language" }
            override fun restart(by: String): String? = null.also { asked += "restart by $by" }
            override fun close(pkg: String): String? = (if (pkg == "a.gone") "نیست" else null).also { asked += "close $pkg" }
            override fun power(on: Boolean): String? = null.also { asked += "power $on" }
            override fun call(phone: String) = if (phone == calling) JSONObject().put("id", "c1") else null
            override fun answer(id: String, phone: String, name: String): String? = (if (id == "c1") null else "سارا زودتر جواب داد").also { asked += "$name calls for $id ${phone == calling}" }
        }
        override val voice = object : Voice {
            override val n = 42L
            override fun list(phone: String) = JSONObject().put("whose", phone)
            override fun begin(phone: String, from: String, kind: String, size: Long, seconds: Int) =
                (if (size > 100) JSONObject().put("error", "بزرگ") else JSONObject().put("id", "v1").put("got", 0)).also { asked += "$kind of $size, $seconds s by $from ${phone == spoken.substringBefore(' ')}" }
            override fun write(phone: String, from: String, text: String) = JSONObject().put("id", "t1").put("got", 0).also { asked += "$from writes $text" }
            override fun piece(phone: String, id: String, at: Long, b: ByteArray) = if (id == "v1") JSONObject().put("got", at + b.size) else JSONObject().put("error", "نیست")
            override fun again(phone: String, id: String): String? = (if (id == "v1") null else "نیست").also { asked += "again $id" }
            override fun remove(phone: String, id: String): String? = (if (id == "v1") null else "نیست").also { asked += "remove $id" }
        }
        override val daily = object : Programs {
            override val n = 7L
            override val edits = 5L
            override fun all() = JSONObject().put("n", edits).put("programs", JSONArray())
            override fun put(a: JSONArray?, of: Long?) = (a != null && a.length() < 3 && (of == null || of == edits)).also { asked += "daily ${a?.length()}" }
            override fun has(id: String) = id.startsWith("d")
            override fun now(id: String): String? = (if (id == "d1") null else "تلویزیون خاموش است").also { asked += "now $id" }
            override fun rest(after: Int) = (after == 10).also { asked += "rest $after" }
            override fun somebody() { hands++ }
            override fun again(on: Boolean) { asked += "again $on" }
        }
    }
    /** As the real one is, but for what the TV shows (LockBox). */
    private val guard = object : Guard {
        override val lock = Lock(null, {}, "a", 0, { 1_800_000_000_000L }, { java.time.ZoneId.of("UTC") }, { 0L })
        override fun brief(phone: String) = JSONObject().put("on", lock.on).put("kid", lock.isKid(phone))
        override fun all() = JSONObject().put("on", lock.on).put("apps", JSONArray(lock.apps))
        override fun set(o: JSONObject, by: String) = lock.set(o, pairing.devices().map { it.id }.toSet(), by)?.toString()
        override fun leave(of: String, minutes: Int) { asked += "leave $of $minutes"; lock.leave(of, minutes) }
        override fun end(of: String) = lock.end(of)
        override fun no(id: String): String? = if (id == "q1") null else "نیست"
        override fun ask(of: String, phone: String, name: String) = JSONObject().put("id", "q1").put("told", JSONArray(listOf("سارا"))).also { asked += "$name asks for $of" }
    }
    private fun lets(of: String) { guard.lock.why(of)?.let { if (Asker.now == Asker.PHONE) throw Locked(of, "برنامه", it) } }
    private var vpnWorks = true
    /** How often somebody of the family did something. */
    private var hands = 0
    private var tvFree = true
    private var counts = true
    /** The phone that gets the news, and the last one that said its language. */
    private var pushed = ""
    private var spoken = ""
    /** The one that is to call. */
    private var calling = ""
    private val pairing = Pairing(null, {})
    private val links = QuickLinks(null, {})
    private val api = Api(box, pairing, Reminders(null) {}, links)
    private fun send(path: String, token: String?, vararg kv: Pair<String, Any>) =
        api.handle("POST", path, emptyMap(), token, JSONObject(kv.toMap()).toString().toByteArray())
    private fun post(path: String, token: String?, vararg kv: Pair<String, Any>) = send(path, token, *kv).status
    private fun phone(name: String): String { pairing.open(); return pairing.pair(pairing.code.value!!, name)!! }

    @Test fun whatIsLockedIsToldToThePhone() {
        val me = phone("مامان"); assertEquals(409, post("/api/lock", me, "on" to true)); assertEquals(409, post("/api/lock", me, "pin" to "1234", "apps" to "x"))
        assertEquals(200, post("/api/lock", me, "on" to true, "pin" to "1234", "apps" to JSONArray(listOf("a.tube"))))
        val r = send("/api/open", me, "pkg" to "a.tube"); val o = JSONObject(String(r.body)); assertEquals(423, r.status); assertTrue(o.getString("error").contains("قفل"))
        o.getJSONObject("locked").let { assertEquals("a.tube", it.getString("of")); assertEquals("app", it.getString("why")); assertEquals("برنامه", it.getString("label")) }
        assertEquals(200, post("/api/open", me, "pkg" to "a.b"))
        for (bad in listOf<Array<Pair<String, Any>>>(arrayOf("minutes" to 30), arrayOf("of" to "a.tube"), arrayOf("of" to "a.tube", "minutes" to 0), arrayOf("of" to "a.tube", "minutes" to 100_000), arrayOf("of" to "rm -rf", "minutes" to 30)))
            assertEquals(bad.joinToString(), 400, post("/api/lock/leave", me, *bad))
        assertEquals(200, post("/api/lock/leave", me, "of" to "a.tube", "minutes" to 30)); assertEquals(200, post("/api/open", me, "pkg" to "a.tube"))
        assertEquals(200, post("/api/lock/end", me, "of" to "a.tube")); assertEquals(409, post("/api/lock/end", me, "of" to "a.tube")); assertEquals(423, post("/api/open", me, "pkg" to "a.tube"))
        assertEquals(200, post("/api/lock/leave", me, "of" to "", "night" to true)); assertTrue("leave  ${Lock.NIGHT}" in asked)
        // a link is for its own steps, and the lock is none of them
        val code = JSONObject(String(send("/api/links", me, "label" to "یوتیوب", "steps" to JSONArray(listOf(JSONObject().put("kind", "app").put("value", "a.tube")))).body)).getString("code"); assertEquals(423, post("/api/go", null, "c" to code))
        // the answer says nothing of the four digits
        assertFalse(String(api.handle("GET", "/api/lock", emptyMap(), me, ByteArray(0)).body).contains("1234")); assertFalse(JSONObject(String(api.handle("GET", "/api/state", emptyMap(), me, ByteArray(0)).body)).getJSONObject("lock").getBoolean("kid"))
    }

    @Test fun aChildsPhoneChangesNothing() {
        val me = phone("مامان"); val before = JSONObject(String(api.handle("GET", "/api/devices", emptyMap(), me, ByteArray(0)).body)).getJSONArray("devices").length()
        assertEquals(200, post("/api/lock", me, "on" to true, "pin" to "1234", "apps" to JSONArray(listOf("a.tube"))))
        // whoever comes with the TV's own code while it is on may be the child; who was invited by the family is not
        fun pair(code: String) = JSONObject(String(send("/api/pair", null, "code" to code, "name" to "بچه").body)).getString("token")
        pairing.open(); val kid = pair(pairing.code.value!!); val aunt = pair(pairing.invite()); assertEquals(before + 2, pairing.devices().size)
        assertEquals(200, post("/api/lock/leave", aunt, "of" to "a.tube", "minutes" to 5)); assertEquals(200, post("/api/lock/end", aunt, "of" to "a.tube"))
        fun get(path: String) = api.handle("GET", path, emptyMap(), kid, ByteArray(0)).status
        for (p in listOf("lock", "lock/leave", "lock/end", "lock/no", "devices/remove", "invite", "links", "setup", "install", "update", "tiles", "theme", "language", "clock", "wifi", "vpn", "vpn/add", "reminders", "message", "daily", "away", "files/throw", "films/new", "films/remove", "backup/make", "backup/restore", "care/restart", "care/close", "care/push", "power", "voice/new", "youtube/key", "call/answer", "photo"))
            assertEquals(p, 403, post("/api/$p", kid))
        for (p in listOf("lock", "devices", "links", "reminders", "wifi", "vpn/servers", "files/list", "backup", "backup/take", "care", "voice", "access", "about")) assertEquals(p, 403, get("/api/$p"))
        assertEquals(403, api.installFile(kid, ByteArray(3).inputStream(), 3).status)
        for (what in Api.KIDS) what.split(" ").let { (m, p) -> assertFalse(what, api.handle(m, p, emptyMap(), kid, "{}".toByteArray()).status.let { it == 403 && p != "/api/lock/pin" || it == 404 && p !in listOf("/api/icon", "/api/photo", "/api/youtube/picture", "/api/films/picture", "/api/archive/item", "/api/archive/picture", "/api/live/logo") }) }
        JSONObject(String(api.handle("GET", "/api/state", emptyMap(), kid, ByteArray(0)).body)).let { s -> assertFalse(s.getBoolean("owner")); assertTrue(s.getJSONObject("lock").getBoolean("kid")); for (k in listOf("care", "files", "backup", "voice", "daily")) assertFalse(k, s.has(k)); assertTrue(s.isNull("call")) }
        assertEquals(423, post("/api/open", kid, "pkg" to "a.tube")); assertEquals(200, post("/api/lock/ask", kid, "of" to "a.tube")); assertTrue("بچه asks for a.tube" in asked); assertEquals(400, post("/api/lock/ask", kid, "of" to "a b"))
        // with the four digits it is a grown-up's
        for (wrong in listOf("", "0000", "9999")) assertEquals(403, post("/api/lock/pin", kid, "pin" to wrong)); assertEquals(403, post("/api/theme", kid, "theme" to 2))
        assertEquals(200, post("/api/lock/pin", kid, "pin" to "1234")); assertEquals(200, post("/api/theme", kid, "theme" to 2))
        repeat(Lock.MISSES) { assertEquals(403, post("/api/lock/pin", kid, "pin" to "0000")) }; assertEquals(409, post("/api/lock/pin", kid, "pin" to "1234"))
        // and a phone that is taken off is nobody's child
        val id = pairing.device(kid)!!.id; assertEquals(200, post("/api/lock", me, "kids" to JSONArray(listOf(id)))); assertTrue(guard.lock.isKid(id)); assertEquals(200, post("/api/devices/remove", me, "id" to id)); assertFalse(guard.lock.isKid(id))
    }

    @Test fun whatStaysAtHome() {
        val me = phone("صدرا"); fun get(token: String?) = api.handle("GET", "/api/usage", emptyMap(), token, ByteArray(0))
        assertEquals(200, get(me).status); assertEquals(401, get(null).status); counts = false; assertEquals(409, get(me).status)
        // what goes between a phone at home and the box is told, both ways; a phone in another city comes by the internet
        val told = java.util.concurrent.atomic.AtomicLong(); val web = WebServer(0, api, { told.addAndGet(it) }) { "x".repeat(5_000).byteInputStream() }.apply { start(5_000, true) }
        try {
            fun ask(path: String, body: ByteArray?, far: Boolean): Int = (java.net.URL("http://127.0.0.1:${web.listeningPort}$path").openConnection() as java.net.HttpURLConnection).run {
                setRequestProperty("Authorization", "Bearer $me"); if (far) setRequestProperty("X-Far", "1")
                if (body != null) { doOutput = true; outputStream.use { it.write(body) } }
                (if (responseCode < 400) inputStream else errorStream).use { it.readBytes().size }
            }
            for ((path, body) in listOf("/app.js" to null, "/api/photo" to ByteArray(300_000), "/api/install/file" to ByteArray(700_000))) {
                val n = ask(path, body, far = false); assertEquals(path, n + (body?.size ?: 0).toLong(), told.getAndSet(0)); ask(path, body, far = true); assertEquals(path, 0L, told.get())
            }
        } finally { web.stop() }
    }

    @Test fun thePageIsNotSentTwice() {
        val page = "<p>سلام</p>".repeat(2_000); var read = 0
        val web = WebServer(0, api, {}, "k1") { name -> read++; if (name == "index.html" || name == "motif.png") page.byteInputStream() else null }.apply { start(5_000, true) }
        try {
            fun ask(path: String, vararg more: Pair<String, String>) = (java.net.URL("http://127.0.0.1:${web.listeningPort}$path").openConnection() as java.net.HttpURLConnection).apply { for ((k, v) in more) setRequestProperty(k, v); responseCode }
            fun body(c: java.net.HttpURLConnection) = c.inputStream.use { it.readBytes() }
            val plain = ask("/"); assertEquals(page, String(body(plain))); assertNull(plain.contentEncoding); assertEquals("no-cache", plain.getHeaderField("Cache-Control"))
            val zip = "Accept-Encoding" to "gzip, deflate"; val small = ask("/", zip); val sent = body(small)
            assertEquals("gzip", small.contentEncoding); assertEquals("Accept-Encoding", small.getHeaderField("Vary")); assertEquals("text/html; charset=utf-8", small.contentType); assertTrue("${sent.size}", sent.size < page.length / 10)
            assertEquals(page, String(java.util.zip.GZIPInputStream(sent.inputStream()).readBytes())); val n = read
            assertArrayEquals("packed once", sent, body(ask("/", zip))); assertEquals(n, read); assertNull("a picture is packed already", ask("/motif.png", zip).contentEncoding)
            val mark = small.getHeaderField("ETag"); val m = read; val same = ask("/", zip, "If-None-Match" to mark)
            assertEquals(304, same.responseCode); assertEquals(mark, same.getHeaderField("ETag")); assertEquals(0, same.contentLength); assertEquals("nor read", m, read)
            assertEquals("another Kashi's", 200, ask("/", zip, "If-None-Match" to "W/\"k0\"").responseCode); assertEquals(404, ask("/none.js", zip).responseCode); assertEquals(404, ask("/../x", zip, "If-None-Match" to mark).responseCode)
            // what the phones ask of the box is never kept
            val state = ask("/api/state", zip, "Authorization" to "Bearer ${phone("صدرا")}", "If-None-Match" to mark); assertEquals(200, state.responseCode); assertEquals("no-store", state.getHeaderField("Cache-Control")); assertNull(state.getHeaderField("ETag"))
        } finally { web.stop() }
    }

    @Test fun aPhoneNeedNotAskForWhatItHas() {
        val page = "<link rel=\"icon\" href=\"icon.png\"><link rel=\"stylesheet\" href=\"style.css\"><a href=\"https://example.com/x.js\">x</a><script src=\"app.js\"></script>"
        fun server(stamp: String) = WebServer(0, api, {}, stamp) { name -> if (name.endsWith(".html")) page.byteInputStream() else "let a".byteInputStream() }.apply { start(5_000, true) }
        val web = server("k1"); val none = server("")
        try {
            fun ask(w: WebServer, path: String) = (java.net.URL("http://127.0.0.1:${w.listeningPort}$path").openConnection() as java.net.HttpURLConnection).run { getHeaderField("Cache-Control") to inputStream.use { String(it.readBytes()) } }
            val (keep, html) = ask(web, "/"); assertEquals("the page itself is always asked for", "no-cache", keep); assertEquals("no-cache", ask(web, "/index.html?k=k1").first)
            assertEquals(page.replace("style.css", "style.css?k=k1").replace("\"app.js", "\"app.js?k=k1"), html)
            assertEquals("max-age=31536000, immutable" to "let a", ask(web, "/app.js?k=k1"))
            // a page still open from the Kashi before gets the file, and does not keep it under the old name
            assertEquals("no-cache", ask(web, "/app.js?k=k0").first); assertEquals("no-cache", ask(web, "/app.js").first)
            assertEquals("no-cache" to page, ask(none, "/")); assertEquals("no-cache", ask(none, "/app.js?k=").first)
        } finally { web.stop(); none.stop() }
    }

    @Test fun whatComesByItself() {
        val me = phone("صدرا")
        fun get(path: String, token: String? = me) = api.handle("GET", path, emptyMap(), token, ByteArray(0))
        assertEquals(401, get("/api/daily", null).status); for (p in listOf("", "/now", "/rest")) assertEquals(p, 401, post("/api/daily$p", null, "id" to "d1", "after" to 10)); assertTrue(asked.isEmpty())
        assertEquals(7, JSONObject(String(get("/api/state").body)).getInt("daily")); assertEquals(200, get("/api/daily").status)
        assertEquals(200, post("/api/daily", me, "programs" to JSONArray("[{},{}]"))); assertEquals("daily 2", asked.last()); assertEquals(409, post("/api/daily", me, "programs" to JSONArray("[1,2,3]"))); assertEquals(409, post("/api/daily", me))
        // made of the list of now, and of one that another phone has changed since
        assertEquals(200, post("/api/daily", me, "programs" to JSONArray("[{}]"), "n" to JSONObject(String(get("/api/daily").body)).getLong("n")))
        fun late(n: Long, programs: String = "[{}]", lang: String = "fa") = api.handle("POST", "/api/daily", mapOf("lang" to lang), me, JSONObject().put("programs", JSONArray(programs)).put("n", n).toString().toByteArray()).let { it.status to JSONObject(String(it.body)) }
        late(4).let { (status, o) -> assertEquals(409, status); assertEquals(5L, o.getLong("n")); assertTrue(o.getBoolean("changed")); assertTrue(o.getString("error").contains("گوشی دیگر")) }
        assertTrue(late(4, lang = "en").second.getString("error").startsWith("Another phone")); late(5, "[1,2,3]").let { (status, o) -> assertEquals(409, status); assertFalse("one of them is none: to send it again helps nobody", o.has("changed")) }
        assertEquals(200, post("/api/daily/now", me, "id" to "d1")); assertEquals("now d1", asked.last()); assertEquals(409, post("/api/daily/now", me, "id" to "d2"))
        val n = asked.size; assertEquals(404, post("/api/daily/now", me, "id" to "x")); assertEquals(404, post("/api/daily/now", me)); assertEquals(n, asked.size)
        assertEquals(200, post("/api/daily/rest", me, "after" to 10)); assertEquals("rest 10", asked.last()); assertEquals(200, post("/api/daily/again", me, "on" to false)); assertEquals("again false", asked.last()); assertEquals(401, post("/api/daily/again", null, "on" to true)); assertEquals(400, post("/api/daily/rest", me, "after" to 7)); assertEquals(400, post("/api/daily/rest", me))
        val k = hands; get("/api/state"); get("/api/daily"); post("/api/key", null, "key" to "ok"); assertEquals("to look is no sign of anybody, nor is a stranger", k, hands); post("/api/key", me, "key" to "ok"); assertEquals(k + 1, hands)
    }

    @Test fun voicesOfTheFamily() {
        val me = phone("صدرا"); val id = pairing.device(me)!!.id
        fun get(path: String, token: String? = me) = api.handle("GET", path, emptyMap(), token, ByteArray(0))
        fun give(b: ByteArray, token: String?, vararg q: Pair<String, String>) = api.handle("POST", "/api/voice/piece", mapOf(*q), token, b)
        assertEquals(401, get("/api/voice", null).status); for (p in listOf("new", "again", "remove")) assertEquals(p, 401, post("/api/voice/$p", null)); assertEquals(401, give(ByteArray(3), null, "id" to "v1", "at" to "0").status); assertTrue(asked.isEmpty())
        assertEquals(42, JSONObject(String(get("/api/state").body)).getInt("voice")); assertEquals("each phone gets its own", id, JSONObject(String(get("/api/voice").body)).getString("whose"))
        assertEquals(200, post("/api/voice/new", me, "kind" to "sound", "size" to 9, "seconds" to 4)); assertEquals("sound of 9, 4 s by صدرا true", asked.last()); assertEquals(200, post("/api/voice/new", me, "kind" to "video", "size" to 9))
        assertEquals(409, post("/api/voice/new", me, "kind" to "video", "size" to 101)); val n = asked.size
        assertEquals(400, post("/api/voice/new", me, "kind" to "film", "size" to 9)); assertEquals(400, post("/api/voice/new", me, "kind" to "sound")); assertEquals(400, post("/api/voice/new", me, "size" to 9)); assertEquals(n, asked.size)
        assertEquals(200, post("/api/voice/new", me, "kind" to "text", "text" to " سلام ")); assertEquals("صدرا writes سلام", asked.last()); assertEquals(200, post("/api/voice/new", me, "kind" to "text", "text" to "x".repeat(400))); assertEquals("صدرا writes ".length + 300, asked.last().length)
        val k = asked.size; assertEquals(400, post("/api/voice/new", me, "kind" to "text", "text" to "  ")); assertEquals(400, post("/api/voice/new", me, "kind" to "text")); assertEquals(k, asked.size)
        // plain bytes, which no JSON is looked for in
        val got = give(byteArrayOf(-1, 0, 7), me, "id" to "v1", "at" to "4"); assertEquals(200, got.status); assertEquals(7, JSONObject(String(got.body)).getInt("got"))
        assertEquals(400, give(ByteArray(3), me, "id" to "v1").status); assertEquals(400, give(ByteArray(3), me, "id" to "v1", "at" to "-1").status); assertEquals(409, give(ByteArray(3), me, "id" to "no", "at" to "0").status)
        for (p in listOf("again", "remove")) { assertEquals(200, post("/api/voice/$p", me, "id" to "v1")); assertEquals("$p v1", asked.last()); assertEquals(409, post("/api/voice/$p", me, "id" to "no")); assertEquals(409, post("/api/voice/$p", me)) }
    }

    @Test fun askedToCall() {
        val me = phone("صدرا"); fun state() = JSONObject(String(api.handle("GET", "/api/state", emptyMap(), me, ByteArray(0)).body))
        assertTrue(state().has("call")); assertTrue(state().isNull("call")); calling = pairing.device(me)!!.id; assertEquals("c1", state().getJSONObject("call").getString("id"))
        assertEquals(401, post("/api/call/answer", null, "id" to "c1")); assertEquals(200, post("/api/call/answer", me, "id" to "c1")); assertEquals("صدرا calls for c1 true", asked.last()); assertEquals(409, post("/api/call/answer", me, "id" to "c0"))
        val tile = JSONObject().put("kind", "call").put("label", "Call me").put("target", "call").put("color", 2); val t = Tile.parseList(JSONArray(listOf(tile)))!!.single()
        assertEquals("به من زنگ بزن", t.label); assertEquals(9, t.symbol); assertEquals("Call me", Tongue.speaking(Tongue.EN) { t.shown })
    }

    @Test fun careFromAfar() {
        val me = phone("صدرا"); val id = pairing.device(me)!!.id
        fun get(path: String, vararg q: Pair<String, String>, token: String? = me) = api.handle("GET", path, mapOf(*q), token, ByteArray(0))
        assertEquals(401, get("/api/care", token = null).status); for (p in listOf("care/push", "care/restart", "care/close", "power")) assertEquals(p, 401, post("/api/$p", null))
        assertTrue("a stranger did nothing", asked.isEmpty())
        val s = JSONObject(String(get("/api/state").body)); assertEquals(7, s.getJSONObject("care").getInt("n")); assertTrue(s.getBoolean("awake")); assertEquals("$id fa", spoken); get("/api/state", "lang" to "en"); assertEquals("$id en", spoken)
        val key = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
        val all = arrayOf<Pair<String, Any>>("endpoint" to "https://web.push.apple.com/a", "p256dh" to key, "auth" to "BTBZMqHH6r4Tts7J_aSIgg", "d" to "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", "pub" to key, "sub" to "https://sadrazkh.github.io", "tv" to "0a1b2c3d", "name" to "خانه")
        assertEquals(200, post("/api/care/push", me, *all)); assertEquals("news of خانه in fa", asked.last()); assertTrue(JSONObject(String(get("/api/care").body)).getBoolean("push"))
        assertEquals(409, post("/api/care/push", me, *all, "name" to "no")); val n = asked.size
        for (bad in listOf("endpoint" to "https://example.com/a", "endpoint" to "http://web.push.apple.com/a", "auth" to "AA", "p256dh" to key.dropLast(1) + "A", "d" to "AA", "tv" to "x")) assertEquals("$bad", 400, post("/api/care/push", me, *all, bad))
        assertEquals("none of these got to the box", n, asked.size)
        assertEquals(200, post("/api/care/push", me, "endpoint" to "")); assertEquals("quiet", asked.last()); assertFalse(JSONObject(String(get("/api/care").body)).getBoolean("push"))
        assertEquals(200, post("/api/care/restart", me)); assertEquals("restart by صدرا", asked.last())
        assertEquals(200, post("/api/care/close", me, "pkg" to "com.a_b.C1")); assertEquals("close com.a_b.C1", asked.last()); assertEquals(409, post("/api/care/close", me, "pkg" to "a.gone")); val m = asked.size
        for (bad in listOf("", "a", "a.b; reboot", "a.b\nreboot", "a.b\n", "$(reboot).b", "a b.c", "-a.b", "a..b", ".a.b", "a.b.", "a.1b", "ا.ب", "a.b&", "a/b.c", "a." + "b".repeat(200))) assertEquals(bad, 400, post("/api/care/close", me, "pkg" to bad))
        assertEquals(400, post("/api/power", me)); assertEquals(400, post("/api/power", me, "on" to "false")); assertEquals(m, asked.size)
        assertEquals(200, post("/api/power", me, "on" to false)); assertEquals("power false", asked.last()); assertEquals(200, post("/api/power", me, "on" to true)); assertEquals("power true", asked.last())
    }

    @Test fun theFilesAndTheBackup() {
        val me = phone("صدرا")
        fun get(path: String, vararg q: Pair<String, String>, token: String? = me) = api.handle("GET", path, mapOf(*q), token, ByteArray(0))
        fun send(path: String, b: ByteArray, vararg q: Pair<String, String>, token: String? = me) = api.handle("POST", path, mapOf(*q), token, b)
        val all = JSONArray(listOf("a", "ب/c"))
        for (p in listOf("files/list", "files/find", "files/take", "files/bin", "backup", "backup/take")) assertEquals(p, 401, get("/api/$p", token = null).status)
        for (p in listOf("folder", "name", "move", "stop", "throw", "back", "empty", "new", "piece").map { "files/$it" } + listOf("make", "new", "piece", "open", "restore").map { "backup/$it" }) assertEquals(p, 401, post("/api/$p", null))
        val s = JSONObject(String(get("/api/state").body)); assertEquals(1, s.getJSONObject("files").getInt("n")); assertEquals(1, s.getInt("backup"))
        assertEquals(200, get("/api/files/list", "place" to "box", "path" to "a").status); assertEquals(409, get("/api/files/list", "place" to "gone").status)
        assertEquals(400, get("/api/files/find", "q" to " ").status); assertEquals(200, get("/api/files/find", "place" to "box", "q" to " عید ").status); assertEquals("find عید in box", asked.last())
        assertEquals(400, get("/api/files/take", "path" to "a").status); assertEquals(400, get("/api/files/take", "path" to "a", "at" to "-1").status); assertEquals(404, get("/api/files/take", "path" to "gone", "at" to "0").status)
        val b = get("/api/files/take", "path" to "a", "at" to "7"); assertEquals(200, b.status); assertArrayEquals(byteArrayOf(7), b.body)
        assertEquals(409, post("/api/files/folder", me, "place" to "box", "name" to " ")); assertEquals(200, post("/api/files/folder", me, "place" to "box", "path" to "a", "name" to " عید ")); assertEquals("folder box/a/عید", asked.last())
        assertEquals(400, post("/api/files/name", me, "name" to "b")); assertEquals(200, post("/api/files/name", me, "path" to "a", "name" to "b"))
        assertEquals(400, post("/api/files/move", me, "place" to "box", "paths" to JSONArray())); assertEquals(200, post("/api/files/move", me, "place" to "box", "paths" to all, "to" to "A1", "into" to "x", "copy" to true)); assertEquals("move box [a, ب/c] A1/x true", asked.last())
        assertEquals(400, post("/api/files/throw", me, "place" to "box")); assertEquals(200, post("/api/files/throw", me, "place" to "box", "paths" to all))
        assertEquals(400, post("/api/files/back", me)); assertEquals(200, post("/api/files/back", me, "ids" to all)); assertEquals("back [a, ب/c]", asked.last())
        // all of it only when that is said
        assertEquals(400, post("/api/files/empty", me)); assertEquals(200, post("/api/files/empty", me, "ids" to all)); assertEquals("empty [a, ب/c]", asked.last()); assertEquals(200, post("/api/files/empty", me, "all" to true)); assertEquals("empty []", asked.last())
        assertEquals(400, post("/api/files/new", me, "name" to "a.pdf")); assertEquals(200, post("/api/files/new", me, "place" to "box", "path" to "", "name" to "a.pdf", "size" to 9))
        val got = send("/api/files/piece", ByteArray(5), "id" to "f1", "at" to "4"); assertEquals(9, JSONObject(String(got.body)).getInt("got")); assertEquals(400, send("/api/files/piece", ByteArray(5), "id" to "f1").status)
        assertEquals(200, get("/api/backup").status); assertEquals(200, post("/api/backup/make", me, "photos" to true)); assertEquals("backup true", asked.last())
        assertEquals(3, get("/api/backup/take", "at" to "0").body.size); assertEquals(404, get("/api/backup/take", "at" to "3").status)
        assertEquals(400, post("/api/backup/new", me)); assertEquals(200, post("/api/backup/new", me, "size" to 3)); assertEquals(200, send("/api/backup/piece", ByteArray(3), "at" to "0").status)
        assertEquals(409, post("/api/backup/open", me, "code" to "bad")); assertEquals(200, post("/api/backup/open", me, "code" to "1"))
        assertEquals(200, post("/api/backup/restore", me)); assertEquals("restore by صدرا", asked.last())
    }

    @Test fun youTubeAndTheServers() {
        val me = phone("صدرا")
        fun get(path: String, vararg q: Pair<String, String>, token: String? = me) = api.handle("GET", path, mapOf(*q), token, ByteArray(0))
        for (p in listOf("youtube", "youtube/search", "youtube/channel", "youtube/picture", "vpn", "vpn/servers")) assertEquals(p, 401, get("/api/$p", token = null).status)
        for (p in listOf("youtube/play", "youtube/keep", "youtube/channels", "youtube/key", "vpn/choose", "vpn/fastest", "vpn/measure", "vpn/fav", "vpn/name", "vpn/self", "vpn/add", "vpn/refresh", "vpn/remove")) assertEquals(p, 401, post("/api/$p", null))
        val s = JSONObject(String(get("/api/state").body)); assertEquals(2, s.getInt("youtube")); assertEquals(2, s.getInt("servers"))
        assertEquals(400, get("/api/youtube/search", "q" to "  ").status); assertEquals(200, get("/api/youtube/search", "q" to " مرضیه ").status); assertEquals("search مرضیه", asked.last())
        val no = get("/api/youtube/search", "q" to "no"); assertEquals(409, no.status); assertTrue(JSONObject(String(no.body)).getBoolean("tv"))
        assertEquals("image/jpeg", get("/api/youtube/picture", "id" to "x").type); assertEquals(404, get("/api/youtube/picture").status)
        assertEquals(200, post("/api/youtube/play", me, "id" to "x")); assertEquals(409, post("/api/youtube/play", me, "id" to "gone"))
        assertEquals(200, post("/api/youtube/channels", me, "id" to "UC1", "name" to "گوگوش", "on" to true)); assertEquals("mine UC1 گوگوش true", asked.last())
        assertEquals(200, post("/api/youtube/channels", me, "url" to " @x ")); assertEquals("mine @x", asked.last())
        assertEquals(409, post("/api/youtube/key", me, "key" to "bad"))
        assertEquals(400, post("/api/vpn/choose", me)); assertEquals(200, post("/api/vpn/choose", me, "id" to "s1")); assertEquals("choose s1", asked.last()); assertEquals(409, post("/api/vpn/choose", me, "id" to "gone"))
        assertEquals(400, post("/api/vpn/add", me, "text" to " ")); assertEquals(409, post("/api/vpn/add", me, "text" to "no")); assertEquals(200, post("/api/vpn/add", me, "text" to "vless://a")); assertEquals("add vless://a by صدرا", asked.last())
        assertEquals(400, post("/api/vpn/remove", me)); assertEquals(400, post("/api/vpn/remove", me, "id" to "a", "sub" to "b")); assertEquals(200, post("/api/vpn/remove", me, "sub" to "b")); assertEquals("drop b", asked.last())
        assertEquals(400, post("/api/vpn/refresh", me)); assertEquals(200, post("/api/vpn/fastest", me)); assertEquals("fastest[]", asked.last())
        assertEquals(200, post("/api/vpn/measure", me, "of" to JSONArray(listOf("a", "b")))); assertEquals("measure[a, b]", asked.last()); assertEquals(400, post("/api/vpn/fastest", me, "of" to JSONArray()))
        assertEquals(400, post("/api/vpn/fav", me, "id" to "s1")); assertEquals(200, post("/api/vpn/fav", me, "id" to "s1", "on" to true)); assertEquals("star s1 true", asked.last()); assertEquals(409, post("/api/vpn/fav", me, "id" to "gone", "on" to true))
        assertEquals(400, post("/api/vpn/name", me, "name" to "خانه")); assertEquals(200, post("/api/vpn/name", me, "sub" to "b", "name" to " خانه ")); assertEquals("name b خانه", asked.last())
        assertEquals(400, post("/api/vpn/self", me)); assertEquals(200, post("/api/vpn/self", me, "on" to false)); assertEquals("self false", asked.last())
        assertEquals(400, post("/api/youtube/keep", me, "id" to "x")); assertEquals(200, post("/api/youtube/keep", me, "id" to "x", "on" to true)); assertEquals("keep x true", asked.last()); assertEquals(409, post("/api/youtube/keep", me, "id" to "gone", "on" to true))
    }

    @Test fun theFilmAppsAddress() {
        val me = phone("صدرا")
        assertEquals(401, post("/api/vod", null, "url" to "https://film.example.com"))
        assertEquals(200, post("/api/vod", me, "url" to " https://film.example.com ")); assertEquals("vod https://film.example.com", asked.last())
        assertEquals(200, post("/api/vod", me, "url" to "")); assertEquals("vod ", asked.last())
        assertEquals(409, post("/api/vod", me, "url" to "https://no")); assertEquals(400, post("/api/vod", me)); assertEquals(400, post("/api/vod", me, "url" to "a".repeat(301)))
        for ((text, is_) in listOf("film.example.com" to "https://film.example.com", "HTTPS://Film.Example.com:8443/admin/#/x" to "https://film.example.com:8443", " https://film.example.com/ " to "https://film.example.com",
            "http://film.example.com" to null, "https://" to null, "film" to null, "ftp://film.example.com" to null, "https://a b.com" to null, "https://u:p@film.example.com" to null, "" to null)) assertEquals(text, is_, FilmApp.address(text))
        assertEquals("http://127.0.0.1:8194", FilmApp.address("http://127.0.0.1:8194/", plain = true)); assertNull(FilmApp.address("http://127.0.0.1:8194"))
    }

    @Test fun theLiveTV() {
        val me = phone("صدرا")
        fun get(path: String, vararg q: Pair<String, String>, token: String? = me) = api.handle("GET", path, mapOf(*q), token, ByteArray(0))
        for (p in listOf("groups", "channels", "logo", "programmes", "now")) assertEquals(p, 401, get("/api/live/$p", token = null).status)
        for (p in listOf("play", "do", "fav")) assertEquals(p, 401, post("/api/live/$p", null))
        assertEquals(1, JSONObject(String(get("/api/state").body)).getInt("live"))
        assertEquals(200, get("/api/live/channels", "in" to "country:GB", "q" to "بی بی سی", "from" to "30").status); assertEquals("channels country:GB بی بی سی 30", asked.last())
        assertEquals(200, get("/api/live/channels", "from" to "-5").status); assertEquals("channels   0", asked.last())
        assertEquals(409, get("/api/live/channels", "in" to "no").status)
        assertEquals("image/png", get("/api/live/logo", "id" to "x").type); assertEquals(404, get("/api/live/logo", "id" to "y").status)
        assertEquals(200, post("/api/live/play", me, "id" to "IRIB3.ir", "in" to "sports", "q" to "")); assertEquals("play IRIB3.ir sports ", asked.last())
        assertEquals(409, post("/api/live/play", me, "id" to "gone")); assertEquals(400, post("/api/live/play", me))
        assertEquals(200, post("/api/live/do", me, "what" to "next")); assertEquals("live next", asked.last()); assertEquals(400, post("/api/live/do", me, "what" to "format")); assertEquals("live next", asked.last())
        assertEquals(200, post("/api/live/fav", me, "id" to "IRIB3.ir", "on" to true)); assertEquals("fav IRIB3.ir true", asked.last()); assertEquals(400, post("/api/live/fav", me, "on" to true))
    }

    @Test fun whatIsOnTheTv() {
        val me = phone("صدرا")
        assertEquals(401, post("/api/now", null, "do" to "toggle", "pkg" to "a")); assertEquals(200, post("/api/now", me, "do" to "toggle", "pkg" to "a")); assertEquals("now toggle 0 a", asked.last())
        assertEquals(200, post("/api/now", me, "do" to "seek", "to" to 5_000_000_000, "pkg" to "a")); assertEquals("now seek 5000000000 a", asked.last())
        assertEquals(200, post("/api/now", me, "do" to "by", "ms" to -10_000, "pkg" to "a")); assertEquals("now by -10000 a", asked.last())
        assertEquals(409, post("/api/now", me, "do" to "next", "pkg" to "gone"))
        val n = asked.size
        for (o in listOf<Array<out Pair<String, Any>>>(arrayOf("do" to "toggle"), arrayOf("do" to "stop", "pkg" to "a"), arrayOf("do" to "seek", "pkg" to "a"), arrayOf("do" to "seek", "to" to -1, "pkg" to "a"), arrayOf("do" to "by", "to" to 5, "pkg" to "a")))
            assertEquals(400, post("/api/now", me, *o))
        assertEquals(n, asked.size)
        fun access(token: String?) = api.handle("GET", "/api/access", emptyMap(), token, ByteArray(0))
        assertEquals(401, access(null).status); assertEquals("none", JSONObject(String(access(me).body)).getString("adb"))
    }

    @Test fun films() {
        val me = phone("صدرا")
        for (p in listOf("/api/films/link", "/api/films/new", "/api/films/play", "/api/films/remove", "/api/files/remove", "/api/player")) assertEquals(p, 401, post(p, null))
        assertEquals(401, api.handle("POST", "/api/films/piece", mapOf("id" to "x", "at" to "0"), null, ByteArray(9)).status)
        assertEquals(400, post("/api/films/link", me, "url" to "file:///data/data/x")); assertEquals(400, post("/api/films/play", me, "url" to "content://x"))
        assertEquals(409, post("/api/films/link", me, "url" to "https://a.ir/no"))
        assertEquals(200, post("/api/films/link", me, "url" to "https://a.ir/a.mkv", "keep" to "2d")); assertEquals("bring https://a.ir/a.mkv 2d box", asked.last())
        assertEquals(400, post("/api/films/new", me, "name" to "a.mkv", "size" to 0)); assertEquals(200, post("/api/films/new", me, "name" to "a.mkv", "size" to 5_000_000_000, "keep" to "seen")); assertEquals("new a.mkv 5000000000 seen box", asked.last())
        // not JSON, whatever it begins with
        val r = api.handle("POST", "/api/films/piece", mapOf("id" to "x", "at" to "5000000000"), me, "{oh".toByteArray())
        assertEquals(200, r.status); assertEquals("piece x 5000000000 3", asked.last()); assertEquals(5_000_000_003, JSONObject(String(r.body)).getLong("got"))
        assertEquals(400, api.handle("POST", "/api/films/piece", mapOf("id" to "x"), me, ByteArray(1)).status)
        assertEquals(200, post("/api/player", me, "do" to "seek", "to" to 90_000)); assertEquals("seek 90000", asked.last())
        assertEquals(200, post("/api/player", me, "do" to "by", "ms" to -10_000)); assertEquals("by -10000", asked.last())
        assertEquals(400, post("/api/files/remove", me, "place" to "F1", "path" to " ")); assertEquals(200, post("/api/files/remove", me, "place" to "F1", "path" to "a")); assertEquals("delete F1 a", asked.last())
        assertEquals(409, post("/api/films/keep", me, "id" to "y", "keep" to "2d"))
        fun get(path: String, q: Map<String, String>) = api.handle("GET", path, q, me, ByteArray(0))
        assertEquals("image/jpeg", get("/api/films/picture", mapOf("id" to "x")).type); assertEquals(404, get("/api/films/picture", mapOf("id" to "y")).status)
        assertNotNull(Tile.parseList(JSONArray().put(Tile.filmsTile.toJson())))
    }

    @Test fun archive() {
        val me = phone("صدرا"); fun get(path: String, q: Map<String, String> = emptyMap()) = api.handle("GET", path, q, me, ByteArray(0))
        for (p in listOf("/api/archive", "/api/archive/look", "/api/archive/keep")) assertEquals(p, 401, post(p, null, "url" to "https://a.ir/a.json"))
        assertEquals(200, get("/api/archive", mapOf("from" to "60", "q" to " خانه ", "group" to "کودک")).status); assertEquals("archive 60 خانه کودک", asked.last())
        assertEquals(200, get("/api/archive/item", mapOf("id" to "a:x")).status); assertEquals(404, get("/api/archive/item", mapOf("id" to "a:y")).status); assertEquals(404, get("/api/archive/item").status)
        assertEquals("image/jpeg", get("/api/archive/picture", mapOf("id" to "a:x")).type); assertEquals(404, get("/api/archive/picture", mapOf("id" to "a:y")).status)
        val before = asked.size
        assertEquals(400, post("/api/archive", me)); assertEquals(400, post("/api/archive", me, "url" to 5)); assertEquals(400, post("/api/archive", me, "url" to "file:///data/data/x")); assertEquals(before, asked.size)
        assertEquals(200, post("/api/archive", me, "url" to " https://a.ir/a.json?key=1 ")); assertEquals("archive at https://a.ir/a.json?key=1", asked.last())
        assertEquals(409, post("/api/archive", me, "url" to "https://a.ir/no")); assertEquals(200, post("/api/archive", me, "url" to "")); assertEquals(200, post("/api/archive/look", me))
        assertEquals(200, post("/api/archive/keep", me, "id" to "a:x")); assertEquals("archive keep a:x -1", asked.last()); assertEquals(200, post("/api/archive/keep", me, "id" to "a:x", "season" to 1)); assertEquals("archive keep a:x 1", asked.last())
        assertEquals(409, post("/api/archive/keep", me, "id" to "a:y"))
        val tile = Tile.parseList(JSONArray().put(JSONObject().put("kind", "films").put("label", "My archive").put("target", "archive")))!!.single()
        assertEquals("آرشیو من", tile.label); assertEquals("آرشیو من", tile.shown); assertEquals("فیلم‌ها", Tile.filmsTile.shown)
    }

    @Test fun aStrangerGetsNothing() {
        assertEquals(401, post("/api/key", null, "key" to "ok"))
        assertEquals(401, post("/api/key", "guess", "key" to "ok"))
        assertEquals(403, post("/api/pair", null, "code" to "123456"))
        assertTrue(asked.isEmpty())
    }

    @Test fun everyPhoneMayDoEverything() {
        val first = phone("صدرا"); val second = phone("مامان‌بزرگ")
        fun get(path: String) = api.handle("GET", path, emptyMap(), second, ByteArray(0))
        assertEquals(200, post("/api/vpn", second, "on" to false))
        assertEquals(200, post("/api/update/auto", second, "on" to false))
        assertEquals(200, post("/api/update/later", second))
        assertEquals("X96", JSONObject(String(get("/api/about").body)).getString("model"))
        assertEquals(200, api.installFile(second, ByteArrayInputStream(ByteArray(3)), 3).status)
        assertEquals(401, api.installFile("guess", ByteArrayInputStream(ByteArray(3)), 3).status)
        assertEquals(listOf("vpn false", "auto false", "later", "install 3"), asked)
        assertTrue(JSONObject(String(get("/api/state").body)).getBoolean("owner"))         // for the phone apps from before 0.4
        for (p in listOf("photos", "reminders", "links", "devices", "wifi")) assertEquals(p, 200, get("/api/$p").status)
        val phones = JSONObject(String(get("/api/devices").body)).getJSONArray("devices").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
        assertEquals(listOf(false, true), phones.map { it.getBoolean("me") })
        assertEquals(409, post("/api/devices/remove", second, "id" to phones[1].getString("id")))
        assertEquals(200, post("/api/devices/remove", second, "id" to phones[0].getString("id")))
        assertEquals(401, post("/api/key", first, "key" to "ok"))
    }

    @Test fun anyPhoneInvitesAnother() {
        assertEquals(401, post("/api/invite", null))
        val code = JSONObject(String(send("/api/invite", phone("a")).body)).getString("code")
        val token = JSONObject(String(send("/api/pair", null, "code" to code, "name" to "b").body)).getString("token")
        assertEquals(200, post("/api/invite", token))
        assertEquals(403, post("/api/pair", null, "code" to code))
    }

    @Test fun aMessageThatDidNotComeIsNoDone() {
        val t = phone("صدرا")
        assertEquals(200, post("/api/message", t, "text" to "سلام", "ring" to true)); assertEquals("صدرا: سلام!", asked.last())
        tvFree = false
        assertEquals(409, post("/api/message", t, "text" to "سلام")); assertEquals("صدرا: سلام", asked.last())
    }

    @Test fun theClockAndTheWifi() {
        val t = phone("a")
        assertEquals(200, post("/api/clock", t, "now" to 1_800_000_000_000L)); assertEquals("clock 1800000000000 null", asked.last())
        assertEquals(200, post("/api/clock", t, "zone" to "Asia/Tehran")); assertEquals("clock null Asia/Tehran", asked.last())
        for (bad in listOf<Array<Pair<String, Any>>>(arrayOf(), arrayOf("now" to "10:00"), arrayOf("zone" to 3), arrayOf("zone" to "Mars"))) assertEquals(400, post("/api/clock", t, *bad))
        asked.clear()
        // 16 letters of two bytes each fill a name; a WPA key has 8 to 63
        for ((ssid, pass) in listOf("خانه" to "", "ا".repeat(16) to "12345678", " a" to "x".repeat(63))) assertEquals(200, post("/api/wifi", t, "ssid" to ssid, "pass" to pass))
        assertEquals("wifi  a " + "x".repeat(63), asked.last())
        assertEquals(400, post("/api/wifi", t, "ssid" to "a", "pass" to "1234567", "later" to true))
        assertEquals(200, post("/api/wifi", t, "ssid" to "a", "pass" to "12345678", "later" to true)); assertEquals("later a 12345678", asked.last())
        assertEquals(200, post("/api/wifi/forget", t, "ssid" to "a")); assertEquals("forget a", asked.last())
        for ((ssid, pass) in listOf("" to "", "ا".repeat(17) to "", "a" to "1234567", "a" to "x".repeat(64))) assertEquals(400, post("/api/wifi", t, "ssid" to ssid, "pass" to pass))
        assertEquals(5, asked.size)
    }

    @Test fun aReminderOnThisVeryMoment() {
        val t = phone("a")
        fun list() = JSONObject(String(api.handle("GET", "/api/reminders", emptyMap(), t, ByteArray(0)).body)).getJSONArray("reminders")
        assertEquals(200, post("/api/reminders", t, "reminders" to JSONArray(listOf(JSONObject().put("text", "قرص").put("time", "09:00").put("once", true)))))
        assertTrue(list().getJSONObject(0).getBoolean("once"))
        assertFalse(list().getJSONObject(0).getBoolean("shown"))        // it is ten o'clock, and that is tomorrow's
        assertEquals(200, post("/api/reminders/now", t, "id" to list().getJSONObject(0).getString("id"))); assertEquals("remind قرص", asked.last())
        assertEquals(404, post("/api/reminders/now", t, "id" to "x"))
    }

    @Test fun theThemeIsSharedAndAnyPhoneCanChangeIt() {
        val first = phone("صدرا"); val second = phone("خانواده")
        fun active(): Int {
            val response = api.handle("GET", "/api/state", emptyMap(), first, ByteArray(0))
            return JSONObject(String(response.body)).getInt("theme")
        }
        assertEquals(9, active())
        for (id in 9 downTo 1) {
            assertEquals(200, post("/api/theme", second, "theme" to id))
            assertEquals(id, active())
        }
        assertEquals(401, post("/api/theme", null, "theme" to 4))
        assertEquals(400, post("/api/theme", second))
        for (bad in listOf(0, -1, 10, 2.5, 4294967298L, "4", true, JSONObject.NULL)) {
            assertEquals(400, post("/api/theme", second, "theme" to bad))
        }
        assertEquals(1, active())
    }

    @Test fun anAppComesLockedOrFromHome() {
        for (good in listOf("https://a.ir/a.apk", "HTTPS://a.ir/a.apk?x=1", "http://192.168.1.5/a.apk", "http://10.0.2.2:8795/a.apk", "http://172.16.0.9", "http://127.0.0.1:8/a")) assertTrue(good, Links.safe(good))
        for (bad in listOf("http://a.ir/a.apk", "http://8.8.8.8/a.apk", "http://192.168.1.5.evil.ir/a.apk", "http://192.168.1.5@evil.ir/a.apk", "http://300.1.1.1/a.apk", "ftp://a.ir/a.apk", "file:///a.apk", "")) assertFalse(bad, Links.safe(bad))
        assertEquals(400, post("/api/install", phone("صدرا"), "url" to "http://a.ir/a.apk")); assertEquals(200, post("/api/install", phone("صدرا"), "url" to "https://a.ir/a.apk"))
    }

    @Test fun aHundredThousandBracketsAreNoRequest() {
        for (path in listOf("/api/pair", "/api/go", "/api/state")) assertEquals(400, api.handle("POST", path, emptyMap(), null, ByteArray(60_000) { '['.code.toByte() }).status)
        assertTrue(api.knows(phone("صدرا"))); assertFalse(api.knows("x")); assertFalse(api.knows(null))
    }

    @Test fun theLettersAreAsLargeAsTheyWereChosen() {
        val me = phone("صدرا"); fun size() = JSONObject(String(api.handle("GET", "/api/state", emptyMap(), me, ByteArray(0)).body)).getInt("letters")
        assertEquals(0, size()); for (n in listOf(2, 1, 0, 2)) { assertEquals(200, post("/api/letters", me, "size" to n)); assertEquals(n, size()) }
        assertEquals(401, post("/api/letters", null, "size" to 1)); for (bad in listOf(-1, 3, 1.5, "1", true, JSONObject.NULL)) assertEquals(400, post("/api/letters", me, "size" to bad)); assertEquals(400, post("/api/letters", me)); assertEquals(2, size())
    }

    @Test fun aFingerOnThePictureAndTheWaitForTheNextOne() {
        val family = phone("مامان‌بزرگ")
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
    }

    @Test fun whatIsANewerVersion() {
        assertTrue(Installer.isNewer("0.3.0", "0.2.9"))
        assertTrue(Installer.isNewer("0.3.0", "0.3.0-beta.1"))
        assertFalse(Installer.isNewer("0.3.0", "0.3.0"))
        assertFalse(Installer.isNewer("0.2.9", "0.3.0-beta.1"))
    }

    @Test fun theLastReleaseIsReadOffItsAddress() {
        assertEquals("0.8.0", Installer.tagIn("https://github.com/sadrazkh/kashi-tv/releases/tag/v0.8.0"))
        assertEquals("", Installer.tagIn("https://github.com/sadrazkh/kashi-tv/releases"))
        for (other in listOf("", "http://login.hotel.example/?next=github.com", "https://github.com/login")) assertNull(other, Installer.tagIn(other))
    }

    @Test fun aOneTapLinkNeedsNoPhoneAndDoesOnlyItsOwn() {
        val phone = phone("صدرا")
        val steps = JSONArray(listOf(JSONObject().put("kind", "vpn"), JSONObject().put("kind", "message").put("value", "سلام")))
        val r = api.handle("POST", "/api/links", emptyMap(), phone, JSONObject().put("label", "سلام").put("steps", steps).put("once", true).toString().toByteArray())
        val code = JSONObject(String(r.body)).getString("code")
        assertEquals(200, api.handle("GET", "/api/go", mapOf("c" to code), null, ByteArray(0)).status)
        assertTrue(asked.isEmpty())                                  // looking at it does nothing: messengers open links by themselves
        vpnWorks = false; assertEquals(409, post("/api/go", null, "c" to code)); assertEquals(listOf("vpn true"), asked)
        vpnWorks = true; tvFree = false; assertEquals(409, post("/api/go", null, "c" to code))      // it did not come: the link still works
        tvFree = true; assertEquals(200, post("/api/go", null, "c" to code)); assertEquals("صدرا: سلام", asked.last())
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
        // two taps at one moment: one of them does it, and one that did not go may be tried again
        val tap = l.find(once.code)!!; assertTrue(l.begins(tap)); assertFalse(l.begins(tap)); l.over(tap); assertTrue(l.begins(tap))
        l.used(tap); l.over(tap); assertFalse("the other one had found it before", l.begins(tap))
        assertNull(l.find(once.code))
        val day = l.add("x", steps("photos" to ""), 1, false, "")!!
        assertTrue(l.begins(day) && l.begins(day)); l.used(day); assertNotNull(l.find(day.code))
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

    private fun Reminders.set(day: Long, minute: Int, vararg r: JSONObject) = assertTrue(put(JSONArray(r.toList()), day, minute))
    /** What comes at that moment, as the box does it: due, and then on the TV. */
    private fun Reminders.comes(day: Long, minute: Int): String? = due(day, minute)?.also { shown(it.id, day, minute, 0) }?.text
    private fun Reminders.look(day: Long, minute: Int) = json(day, minute).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }

    @Test fun onceADayAtItsTime() {
        val r = Reminders(null) { saved = it }
        r.set(100, 600, one("09:00"), one("21:30", "قطره"))         // it is ten o'clock
        assertNull(r.comes(100, 600))                               // nine was an hour before this one was made
        assertFalse(r.look(100, 600)[0].getBoolean("shown"))        // and nobody says that it came
        assertNull(r.comes(100, 1289))
        assertEquals("قطره", r.due(100, 1290)!!.text)
        assertFalse(r.look(100, 1290)[1].getBoolean("shown"))       // not on the TV yet: it stays due
        assertEquals("قطره", r.comes(100, 1291)); assertNull(r.comes(100, 1291))
        assertTrue(r.look(100, 1291)[1].getBoolean("shown"))
        assertEquals("قرص", r.comes(101, 540 + Reminders.LATE))     // the box was off at nine
        assertNull(r.comes(102, 541 + Reminders.LATE))              // too late to be of use
        val id = r.due(102, 1290)!!.id; r.shown(id, 102, 1290, 5); r.seen(id, 102, 7)
        val again = Reminders(saved) {}.look(102, 1300)[1]
        assertEquals(7L, again.getLong("seen")); assertTrue(again.getBoolean("shown"))
        assertEquals(0L, r.look(103, 5)[1].getLong("seen"))
    }

    @Test fun oneForThisMinuteComesAtOnce() {
        val r = Reminders(null) {}
        r.set(100, 600, one("10:00")); assertEquals("قرص", r.comes(100, 600)); assertNull(r.comes(100, 601))
        assertEquals("قرص", r.comes(101, 600))
        r.set(100, 601, one("10:00")); assertEquals("قرص", r.comes(100, 601))          // the minute ended on the way
        r.set(100, 602, one("10:00")); assertNull(r.comes(100, 602)); assertEquals("قرص", r.comes(101, 600))
        r.set(100, 0, one("23:59")); assertEquals("قرص", r.comes(100, 0)); assertEquals("قرص", r.comes(100, 1439))
    }

    @Test fun lateOverMidnight() {
        val r = Reminders(null) {}
        r.set(100, 600, one("23:30"))
        assertEquals("قرص", r.comes(101, 15)); assertNull(r.comes(101, 16))             // the power was gone at half past eleven
        assertEquals("قرص", r.comes(101, 1410))
    }

    @Test fun oneTimeOnly() {
        val r = Reminders(null) { saved = it }
        r.set(100, 600, one("11:00").put("once", true), one("12:00", "قطره"))
        val shownThen = r.look(100, 600)
        assertEquals("قرص", r.comes(100, 660))
        assertEquals(2, r.look(100, 1439).size)                     // the phones see that day that it was seen
        assertEquals(listOf("قطره"), r.look(101, 0).map { it.getString("text") })
        assertNull(r.comes(101, 660))
        r.set(101, 700, *shownThen.toTypedArray())                  // a phone that still has the old list in hand
        assertEquals(listOf("قطره"), Reminders(saved) {}.look(101, 700).map { it.getString("text") })
        r.set(101, 700, one("11:00").put("once", true))             // made at 11:40 for eleven: tomorrow, and still there then
        assertEquals(1, r.look(102, 0).size); assertEquals("قرص", r.comes(102, 660)); assertEquals(0, r.look(103, 0).size)
    }

    @Test fun shownNowItKeepsTheTurnStillToCome() {
        val r = Reminders(null) {}
        r.set(100, 480, one("09:00"))
        val id = r.look(100, 480)[0].getString("id")
        r.shown(id, 100, 500, 50); r.seen(id, 100, 60)
        r.look(100, 500)[0].let { assertTrue(it.getBoolean("shown")); assertEquals(60L, it.getLong("seen")) }
        assertEquals("قرص", r.due(100, 540)!!.text)
        r.shown(id, 100, 540, 70); assertEquals(0L, r.look(100, 540)[0].getLong("seen"))  // that «دیدم» was for the other
        r.seen(id, 100, 80); r.shown(id, 100, 541, 75); assertEquals(80L, r.look(100, 541)[0].getLong("seen"))
        assertNull(r.due(100, 541))
        // asked for just as its time comes, that was its turn
        r.shown(id, 101, 540, 90); assertNull(r.due(101, 540)); assertNotNull(r.due(102, 540))
        assertNull(r.find("x")); assertEquals("قرص", r.find(id)!!.text)
    }

    /** Midnight of day 0 is 0 ms here. */
    private fun ms(day: Long, minute: Int) = (day * 1440 + minute) * 60_000
    private fun Reminders.missing(day: Long, minute: Int) = missed(day, minute, ms(day, minute)).map { it.text }

    @Test fun nobodyHasSeenIt() {
        val r = Reminders(null) { saved = it }
        r.set(100, 480, one("09:00").put("tell", true), one("09:10", "قطره"))
        assertTrue(r.look(100, 480)[0].getBoolean("tell")); assertEquals("made after its time for today", emptyList<String>(), r.missing(100, 481))
        r.comes(100, 540); assertEquals(emptyList<String>(), r.missing(100, 569)); assertEquals("only the one that is to be told of", listOf("قرص"), r.missing(100, 570)); assertEquals("once", emptyList<String>(), r.missing(100, 571)); assertEquals("after a restart, too", emptyList<String>(), Reminders(saved) {}.missed(100, 600, ms(100, 600)).map { it.text })
        // seen in time, and seen late
        val id = r.look(101, 0)[0].getString("id"); r.comes(101, 540); r.seen(id, 101, ms(101, 560)); assertEquals(emptyList<String>(), r.missing(101, 575))
        // a «دیدم» of the morning, when a phone showed it, is not one for its time
        r.shown(id, 102, 400, 0); r.seen(id, 102, ms(102, 401)); assertEquals("the TV was off at nine", listOf("قرص"), r.missing(102, 580))
        // over midnight; and hours later it is no news
        assertEquals("twelve hours are the end of it", emptyList<String>(), r.missing(103, 541 + 720))
        val n = Reminders(null) {}; n.set(100, 480, one("23:50", "شب").put("tell", true)); n.comes(100, 1430); assertEquals(emptyList<String>(), n.missing(101, 19)); assertEquals(listOf("شب"), n.missing(101, 20)); assertEquals(emptyList<String>(), n.missing(101, 21))
        n.comes(101, 1430); n.seen(n.look(101, 1430)[0].getString("id"), 102, ms(102, 5)); assertEquals("seen after midnight", emptyList<String>(), n.missing(102, 30))
        // a phone that knows nothing of it leaves it as it is, and one that does may turn it off
        val a = r.look(104, 1300); r.set(104, 1300, *a.map { JSONObject(it.toString()).apply { remove("tell") } }.toTypedArray()); assertTrue(r.look(104, 1300)[0].getBoolean("tell"))
        r.set(104, 1300, *a.map { it.put("tell", false) }.toTypedArray()); assertEquals(emptyList<String>(), r.missing(105, 600))
    }

    @Test fun theClockIsPutRight() {
        fun at(day: Long, minute: Int, vararg time: String) = Reminders(null) { saved = it }.also { r -> r.set(day, minute, *time.map { one(it, it) }.toTypedArray()) }
        // back: what came today does not come again, on whatever day that is now
        for ((day, minute) in listOf(100L to 510, 99L to 545, 70L to 545, 99L to 1430)) {
            val r = at(100, 530, "09:00"); assertEquals("09:00", r.comes(100, 540))
            assertNull("$day $minute", r.comes(day, minute))
            if (day == 100L) assertNull(r.comes(100, 540))
        }
        // and what did not come yet still does: that same day, and all of it the next
        val r = at(99, 0, "09:00", "12:00"); r.comes(99, 540); r.comes(99, 720); assertEquals("09:00", r.comes(100, 545))
        assertNull(r.comes(70, 560)); assertEquals("12:00", r.comes(70, 720)); assertEquals("09:00", r.comes(71, 540))
        // over a midnight only an hour away: its day keeps what it had
        val m = at(100, 5, "00:10", "23:45"); assertEquals("00:10", m.comes(100, 10)); assertNull(m.comes(99, 1410))
        assertEquals("23:45", m.comes(99, 1425)); assertNull(m.comes(100, 10))
        // forward to another day loses nothing
        val f = at(100, 530, "09:00", "21:00"); f.comes(100, 540)
        assertEquals("09:00", f.comes(101, 545)); assertEquals("21:00", f.comes(101, 1260))
        // the box was an hour and a half ahead: made "at ten" for nine o'clock, which is still to come
        val w = at(100, 600, "09:00"); assertNull(w.comes(100, 510)); assertEquals("09:00", w.comes(100, 540))
        // years ahead when it last came, and right only after a restart
        val a = at(3_000, 530, "09:00"); a.comes(3_000, 540)
        assertEquals("09:00", Reminders(saved) {}.comes(100, 540))
    }

    @Test fun theListOfAnOlderVersion() {
        fun old(id: String, minute: Int, day: Long, seen: Long) = """{"id":"$id","text":"$id","minute":$minute,"day":$day,"seen":$seen}"""
        val r = Reminders("[" + listOf(old("seen", 540, 100, 7), old("later", 550, 100, 0), old("new", 700, 0, 0)).joinToString(",") + "]") {}
        val l = r.look(100, 600)
        assertEquals(listOf("seen", "later", "new"), l.map { it.getString("id") })
        assertEquals(listOf(true, false, false), l.map { it.getBoolean("shown") })     // made at ten for a time before: that never came
        assertEquals(7L, l[0].getLong("seen")); assertFalse(l[0].getBoolean("once"))
        assertNull(r.comes(100, 600)); assertEquals("new", r.comes(100, 700))
        assertEquals("seen", r.comes(101, 545)); assertEquals("later", r.comes(101, 550))
    }

    @Test fun refusesWhatIsNotOne() {
        val r = Reminders(null) {}
        for (t in listOf("24:00", "9:00", "", "09:60")) assertFalse(t, r.put(JSONArray(listOf(one(t))), 1, 1))
        assertFalse(r.put(JSONArray(listOf(one("09:00", " "))), 1, 1))
        assertFalse(r.put(null, 1, 1))
    }
}

class AwayTest {
    /** A relay with one request waiting. [raw]: whether it takes an answer as it is. */
    private class Relay : NanoHTTPD("127.0.0.1", 0) {
        class Answer(val id: String, val status: Int, val type: String, val body: ByteArray, val raw: Boolean) { val json get() = JSONObject(String(body, Charsets.UTF_8)) }
        val answers = LinkedBlockingQueue<Answer>()
        val asks = LinkedBlockingQueue<JSONObject>()
        @Volatile var raw = false
        /** What was left with it, and how long ago it told the phones; watched null: it is from before it could. */
        @Volatile var watched: LinkedBlockingQueue<JSONObject>? = null
        @Volatile var told: Long? = null
        /** A wait there ends when this does. */
        @Volatile var hold: CountDownLatch? = null
        val waited = CountDownLatch(1)
        /** What it says to a box it does not let in, and until when the time of one is that it does. */
        @Volatile var no: String? = null
        @Volatile var until = 0L
        override fun serve(s: IHTTPSession): Response {
            val body = ByteArray(s.headers["content-length"]!!.toInt()).also { java.io.DataInputStream(s.inputStream).readFully(it) }
            if (s.headers["authorization"] != "Bearer key" && s.headers["x-box"] != "e".repeat(64)) return newFixedLengthResponse(Response.Status.UNAUTHORIZED, "text/plain", "")
            no?.let { return newFixedLengthResponse(Response.Status.FORBIDDEN, "application/json", it) }
            val out = when (s.uri) {
                "/box/hello" -> if (s.headers["x-box"] == "e".repeat(64)) JSONObject().put("box", Away.idOf("e".repeat(64))).put("udp", false).put("open", true) else JSONObject().put("box", Away.idOf(s.headers["x-box"]!!)).apply { if (raw) put("raw", true).put("version", "0.8.0"); if (watched != null) put("watch", true) }
                "/box/poll" -> { waited.countDown(); hold?.await(20, TimeUnit.SECONDS); JSONObject().put("asks", JSONArray(listOfNotNull(asks.poll()))) }
                "/box/watch" -> {
                    val all = watched ?: return newFixedLengthResponse(Response.Status.NOT_FOUND, "application/json", "{}")
                    all.add(JSONObject(String(body, Charsets.UTF_8))); JSONObject().put("told", told ?: JSONObject.NULL)
                }
                else -> {
                    val id = s.headers["x-ask"]
                    answers.add(if (id != null) Answer(id, s.headers["x-status"]!!.toInt(), s.headers["content-type"]!!, body, true)
                    else JSONObject(String(body, Charsets.UTF_8)).let { Answer(it.getString("id"), it.getInt("status"), it.getString("type"), Base64.getDecoder().decode(it.getString("body")), false) })
                    JSONObject()
                }
            }
            if (until > 0 && (s.uri == "/box/hello" || s.uri == "/box/poll")) out.put("until", until)
            return newFixedLengthResponse(Response.Status.OK, "application/json", out.toString())
        }
    }

    @Test fun aRelayThatIsLentEndsAndGoesOn() {
        val relay = Relay().apply { start(5_000, true); until = 1_900_000_000_000 }
        try {
            val away = Away(Api(ApiTest().box, Pairing(null, {}), Reminders(null) {}, QuickLinks(null, {})), "s".repeat(64)); val place = Away.Place("http://127.0.0.1:${relay.listeningPort}", "key")
            fun refused() { assertTrue(runCatching { away.wait(place) }.isFailure); assertFalse(away.up) }
            away.wait(place); assertTrue(away.up); assertEquals(1_900_000_000_000, away.until); assertEquals("", away.no)
            // renewed while it is here: each wait says so
            relay.until = 1_950_000_000_000; away.wait(place); assertEquals(1_950_000_000_000, away.until)
            relay.no = "{\"error\":\"over\",\"until\":1700000000000}"; refused(); assertEquals("over", away.no); assertEquals(1_700_000_000_000, away.until)
            for ((why, word) in listOf("over" to "تمام شده", "off" to "بسته", "many" to "جای تازه")) {
                relay.no = "{\"error\":\"$why\"}"; refused(); assertEquals(why, away.no)
                // who puts the line in hears it too; and no key is asked for (app.js)
                away.check(place)!!.let { assertTrue(it, it.contains(word)); assertFalse(it, it.contains("کلید")) }
            }
            // of a place before the relay, or a relay that says what is not known here
            for (other in listOf("{\"error\":\"x\"}", "<html>", "[]", "")) { relay.no = other; refused(); assertEquals(other, "", away.no); assertTrue(away.check(place)!!.contains("نرسیدم")) }
            relay.no = "{\"error\":\"over\"}"; refused(); relay.no = null; relay.until = 0; away.wait(place); assertTrue(away.up); assertEquals("", away.no); assertEquals("one without an end", 0, away.until)
            assertTrue(runCatching { away.wait(place.copy(key = "other")) }.isFailure); assertEquals("key", away.no); away.leave(); assertEquals("", away.no)
        } finally { relay.stop() }
    }

    @Test fun answersThePhonesOfAnotherCity() {
        val relay = Relay().apply { start(5_000, true) }
        try {
            val pairing = Pairing(null, {}); pairing.open()
            val code = pairing.code.value!!
            val api = Api(ApiTest().box, pairing, Reminders(null) {}, QuickLinks(null, {}))
            val away = Away(api, "s".repeat(64)); val place = Away.Place("http://127.0.0.1:${relay.listeningPort}", "key")
            assertNull(away.check(place))
            assertNotNull(away.check(place.copy(key = "other"))); assertTrue(away.check(place.copy(key = ""))!!.contains("کلید می‌خواهد"))
            assertTrue("until it says otherwise", away.bridge && !away.open)
            // one for everybody asks for no key, and may have no bridge
            Away(api, "e".repeat(64)).let { assertNull(it.check(place.copy(key = ""))); it.wait(place.copy(key = "")); assertTrue(it.up && it.open && !it.bridge) }
            fun ask(id: String, method: String, path: String, token: String, body: JSONObject, query: JSONObject = JSONObject()): Relay.Answer {
                relay.asks.add(JSONObject().put("id", id).put("method", method).put("path", path).put("query", query).put("token", token)
                    .put("body", Base64.getEncoder().encodeToString(body.toString().toByteArray())))
                away.wait(place)
                return relay.answers.poll(5, TimeUnit.SECONDS)!!.also { assertEquals(id, it.id) }
            }
            // the TV's own digits only before the TV; an invitation from anywhere
            for (no in listOf(code, "0".repeat(32))) assertEquals(403, ask("1", "POST", "/api/pair", "", JSONObject().put("code", no)).status)
            val token = ask("2", "POST", "/api/pair", "", JSONObject().put("code", pairing.invite()).put("name", "صدرا")).json.getString("token")
            assertEquals(200, ask("3", "POST", "/api/message", token, JSONObject().put("text", "سلام")).status)
            assertEquals(401, ask("4", "GET", "/api/state", "guess", JSONObject()).status)
            assertTrue(away.up)
            val look = JSONObject().put("raw", "1")
            val packed = ask("5", "GET", "/api/screen", token, JSONObject(), look); assertFalse(packed.raw); assertEquals("", away.version)
            // a relay of 0.4 in its place: known by its next hello
            relay.raw = true; away.up = false
            val whole = ask("6", "GET", "/api/screen", token, JSONObject(), look); assertTrue(whole.raw); assertEquals("0.8.0", away.version)
            assertArrayEquals(packed.body, whole.body); assertEquals("application/octet-stream", whole.type); assertEquals(200, whole.status)
            val no = ask("7", "GET", "/api/nothing", token, JSONObject()); assertTrue(no.raw); assertEquals(404, no.status); assertTrue(no.json.has("error"))
            // and an older one again
            relay.raw = false; away.up = false
            assertFalse(ask("8", "GET", "/api/state", token, JSONObject()).raw); assertEquals("", away.version)
        } finally { relay.stop() }
    }

    @Test fun theRelayBeforeIsNotWaitedFor() {
        val held = CountDownLatch(1); val old = Relay().apply { hold = held; start(30_000, true) }; val new = Relay().apply { raw = true; start(5_000, true) }
        try {
            val away = Away(Api(ApiTest().box, Pairing(null, {}), Reminders(null) {}, QuickLinks(null, {})), "s".repeat(64)); fun at(r: Relay) = Away.Place("http://127.0.0.1:${r.listeningPort}", "key")
            var threw = false; val waits = thread { threw = runCatching { away.wait(at(old)) }.isFailure }
            assertTrue(old.waited.await(10, TimeUnit.SECONDS)); assertTrue(away.up); assertEquals("", away.version)
            away.leave(); waits.join(10_000); assertFalse("it is still there", waits.isAlive); assertTrue(threw); assertFalse(away.up)
            away.wait(at(new)); assertTrue(away.up); assertEquals("0.8.0", away.version)
            // greeted anew, too, where a word of the one before came in between
            held.countDown(); away.wait(at(old)); assertEquals("", away.version); assertEquals(3, away.greeted)
        } finally { held.countDown(); old.stop(); new.stop() }
    }

    @Test fun aLockedRequestIsReadHereAndNowhereElse() {
        val relay = Relay().apply { start(5_000, true); raw = true }
        try {
            val pairing = Pairing(null, {}); val api = Api(ApiTest().box, pairing, Reminders(null) {}, QuickLinks(null, {}))
            val away = Away(api, "s".repeat(64)); val place = Away.Place("http://127.0.0.1:${relay.listeningPort}", "key")
            fun send(b: ByteArray): Relay.Answer {
                relay.asks.add(JSONObject().put("id", "1").put("method", "POST").put("path", "/api/sealed").put("query", JSONObject()).put("token", "").put("body", Base64.getEncoder().encodeToString(b)))
                away.wait(place)
                return relay.answers.poll(5, TimeUnit.SECONDS)!!
            }
            fun SealedTest.Phone.says(path: String, body: String = "", method: String = "POST"): Pair<Int, JSONObject> {
                val a = send(ask(path, body, method)); assertEquals(200, a.status)
                val (head, out) = read(a.body); return head.getInt("s") to JSONObject(String(out))
            }
            // an invitation is a lock, and once: with what it brings the phone is a phone
            val code = pairing.invite(); assertTrue(code.startsWith("5ea1")); assertTrue(Pairing.isInvitation(code)); val guest = SealedTest.Phone(code)
            assertEquals(425, guest.says("/api/pair").first); assertEquals("an invitation is no phone", 401, guest.says("/api/state", method = "GET").first)
            val (ok, got) = guest.says("/api/pair", JSONObject().put("code", code).put("name", "مامان").toString()); assertEquals(200, ok)
            val token = got.getString("token"); assertTrue(token.startsWith("5ea1")); assertEquals(64, token.length); assertEquals("مامان", pairing.device(token)!!.name); assertEquals(401, send(guest.ask("/api/pair")).status)
            val me = SealedTest.Phone(token); assertEquals(425, me.says("/api/message", "{}").first); assertEquals(1, me.says("/api/state", method = "GET").second.getInt("seals")); assertEquals(200, me.says("/api/message", """{"text":"سلام"}""").first)
            assertEquals(404, me.says("/api/sealed", "{}").first); pairing.open(); assertEquals("six digits before the TV alone", 403, me.says("/api/pair", JSONObject().put("code", pairing.code.value!!).toString()).first)
            // a one-tap link is a lock too, for its own steps and nothing else
            val made = me.says("/api/links", """{"label":"فیلم","steps":[{"kind":"message","value":"سلام"}],"once":true}""").second.getString("code"); assertTrue(made.startsWith("5ea1")); val tap = SealedTest.Phone(made)
            assertEquals(425, tap.says("/api/go").first); assertEquals(401, tap.says("/api/state", method = "GET").first); assertEquals(404, tap.says("/api/go", """{"c":"x"}""").first)
            assertEquals(200, tap.says("/api/go", JSONObject().put("c", made).toString()).first); assertEquals("once", 401, send(tap.ask("/api/go", JSONObject().put("c", made).toString())).status)
            // one that was taken off is not even answered so
            val other = pairing.pair(pairing.code.value!!, "صدرا")!!; assertTrue(pairing.remove(pairing.devices()[0].id, pairing.device(other)!!)); assertEquals(401, send(me.ask("/api/state")).status); assertEquals(401, send(ByteArray(3)).status)
        } finally { relay.stop() }
    }

    @Test fun leavesAWordForThePhones() {
        val relay = Relay().apply { start(5_000, true) }
        try {
            val away = Away(Api(ApiTest().box, Pairing(null, {}), Reminders(null) {}, QuickLinks(null, {})), "s".repeat(64)); val place = Away.Place("http://127.0.0.1:${relay.listeningPort}", "key")
            away.wait(place); assertFalse("one from before it", away.watches); assertEquals(1, away.greeted)
            assertTrue(runCatching { away.watch(place, 60_000, emptyList()) }.isFailure)
            val all = LinkedBlockingQueue<JSONObject>(); relay.watched = all; away.wait(place); assertFalse("known by its next hello", away.watches); away.up = false; away.wait(place); assertTrue(away.watches); assertEquals(2, away.greeted)
            val sends = listOf(Push.Send("https://web.push.apple.com/a", mapOf("TTL" to "86400", "Urgency" to "high"), byteArrayOf(0, -1, 7)))
            assertNull(away.watch(place, 600_000, sends)); relay.told = 5_000; assertEquals(5_000L, away.watch(place, 0, emptyList()))
            val one = all.poll()!!; assertEquals(600_000, one.getInt("after")); val s = one.getJSONArray("sends").getJSONObject(0); assertEquals("https://web.push.apple.com/a", s.getString("url")); assertEquals("high", s.getJSONObject("headers").getString("Urgency"))
            assertArrayEquals(byteArrayOf(0, -1, 7), Base64.getDecoder().decode(s.getString("body"))); assertEquals(0, all.poll()!!.getJSONArray("sends").length())
            assertTrue("with another key it takes nothing", runCatching { away.watch(place.copy(key = "other"), 600_000, sends) }.isFailure); assertNull(all.poll())
        } finally { relay.stop() }
    }

    @Test fun introducesAPhoneFromAfar() {
        val relay = Relay().apply { start(5_000, true) }; val calls = mutableListOf<String>()
        try {
            val api = Api(ApiTest().box, Pairing(null, {}), Reminders(null) {}, QuickLinks(null, {}))
            val place = Away.Place("http://127.0.0.1:${relay.listeningPort}", "key"); val name = "kashi" + "0a".repeat(13) + "z"; var full = false
            val away = Away(api, "s".repeat(64)) { q -> calls.add("$q"); if (full) null else listOfNotNull("192.0.2.1:5", q.optString("via").ifEmpty { null }) }
            fun ask(body: String, udp: String?, by: Away = away): Relay.Answer {
                relay.asks.add(JSONObject().put("id", "1").put("method", "POST").put("path", "/api/line").put("token", "")
                    .put("query", JSONObject().apply { if (udp != null) put("udp", udp) }).put("body", Base64.getEncoder().encodeToString(body.toByteArray())))
                by.wait(place)
                return relay.answers.poll(5, TimeUnit.SECONDS)!!
            }
            val good = """{"line":"$name"}"""
            val r = ask(good, "443"); assertEquals(200, r.status); assertEquals("""["192.0.2.1:5","127.0.0.1:443"]""", r.json.getJSONArray("at").toString())
            fun told(i: Int) = JSONObject(calls[i]).let { q -> q.keys().asSequence().associateWith { q.get(it).toString() } }
            assertEquals(1, calls.size); assertEquals(mapOf("line" to name, "via" to "127.0.0.1:443"), told(0))
            for (no in listOf(ask(good, null), ask(good, "0"), ask(good, "x"), ask("""{"line":"kashi x"}""", "443"), ask("{}", "443"))) assertEquals(409, no.status)
            assertEquals(1, calls.size)
            // a relay without a bridge: the phone says how it looks from outside
            val seen = """{"line":"$name","at":["203.0.113.7:5000"]}"""
            assertEquals("""["192.0.2.1:5"]""", ask(seen, null).json.getJSONArray("at").toString()); assertEquals(mapOf("line" to name, "at" to """["203.0.113.7:5000"]"""), told(1))
            for (no in listOf("[]", "[\"tv.example.com:5\"]", "[5]", "[\"1.1.1.1:5\",\"1.1.1.1:5\",\"1.1.1.1:5\",\"1.1.1.1:5\",\"1.1.1.1:5\"]")) assertEquals(no, 409, ask("""{"line":"$name","at":$no}""", null).status)
            assertEquals("with a bridge that word counts for nothing", 200, ask(seen, "443").status); assertEquals("127.0.0.1:443", told(2)["via"]); assertEquals(3, calls.size)
            full = true; assertEquals(409, ask(good, "443").status)                                  // the link has no room
            assertEquals(409, ask(good, "443", Away(api, "s".repeat(64))).status)                    // or does not run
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
