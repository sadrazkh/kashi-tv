package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.util.Base64

enum class Key { UP, DOWN, LEFT, RIGHT, OK, BACK, HOME, PLAY, VOLUP, VOLDOWN, MUTE, ENTER }

/** What a phone can ask of the box. AndroidBox is the real one; the tests have their own. A String? is null when done, else what is in the way, said to the user. */
interface Box {
    fun state(): JSONObject
    fun key(k: Key): Boolean
    /** All that is to stand in the place one writes in on the TV. */
    fun type(text: String): Boolean
    /** A finger on the TV's picture, at this part of its width and height. */
    fun tap(x: Double, y: Double): Boolean
    /** Waits up to [ms] for a picture of the TV after number [after], or for another place to write in or another QR code than [field] is the number of. */
    fun screen(after: Long, field: Int, ms: Long): Look
    /** [about]: its number, the place to write in and where a QR code on it leads to; [jpeg]: null when there is no new one to see. */
    class Look(val about: JSONObject, val jpeg: ByteArray?)
    fun apps(): JSONArray
    fun icon(pkg: String): ByteArray?
    fun openApp(pkg: String): String?
    fun openLink(url: String): String?
    fun vpn(on: Boolean): String?
    /** Waits up to [seconds] for the VPN to be up. */
    fun vpnUp(seconds: Int): Boolean
    fun vpnImport(text: String): Boolean
    fun vpnBypass(pkg: String, bypass: Boolean)
    fun tiles(): List<Tile>
    fun saveTiles(tiles: List<Tile>)
    var theme: Int
    /** How large the TV writes, of [Letters.SIZES]. */
    var letters: Int
    /** The TV's own, of [Tongue.ALL]. */
    var language: String
    /** A sentence over the whole TV; [ring]: with a sound, until «دیدم» is pressed. */
    fun message(from: String, text: String, ring: Boolean): String?
    /** Shows it this moment, as if its time had come. */
    fun remind(r: Reminders.Reminder): String?
    fun setup(what: String): String?
    /** What Kashi may do here and what is not allowed yet. */
    fun access(): JSONObject
    /** A button for what is on the TV, whichever app it is of; [pkg]: the one the phone showed. [ms]: the place to go to, or how far from here. */
    fun now(what: String, ms: Long, pkg: String): String?
    /** These two begin it; how it goes is in state().install. */
    fun install(url: String): String?
    fun update(): String?
    /** Not asked about for a day, and not put on by itself either. */
    fun updateLater()
    /** Kashi puts a new version that nobody answered about on by itself, at night. */
    fun autoUpdate(on: Boolean)
    /** The box and what it lets Kashi do; up to ten seconds. */
    fun about(): JSONObject
    fun installFile(apk: InputStream, size: Long): String?
    fun photos(): List<String>
    fun photo(name: String, small: Boolean): ByteArray?
    fun addPhoto(jpeg: ByteArray): String?
    fun removePhoto(name: String): Boolean
    fun showPhotos(): String?
    /** The relay to use from now on; an empty [url]: none. */
    fun away(url: String, key: String): String?
    /** Today and the minute of the day, by Kashi's clock. */
    fun clock(): Pair<Long, Int>
    /** Puts that clock right by a phone's; null: this part stays as it is. False: not a time, or not a zone. */
    fun setClock(now: Long?, zone: String?): Boolean
    /** How much internet it has used ([Usage]); null: this box does not tell what its lines carry. */
    fun usage(): JSONObject?
    /** The Wi-Fi of the box and those around it, looked for up to 15 seconds. */
    fun wifi(): JSONObject
    /** Up to 40 seconds. An empty [pass]: it is open, or known to the box. */
    fun joinWifi(ssid: String, pass: String): String?
    /** Kept for a home the box is not in yet. */
    fun laterWifi(ssid: String, pass: String): String?
    fun forgetWifi(ssid: String): String?
    val films: Shelf
    val live: Live
    /** Where Kashi Film finds its server ([FilmApp]), up to 20 seconds. */
    fun vodAt(url: String): String?
    val youtube: YouTube
    val servers: Servers
    val cabinet: Cabinet
    val backup: Backup
    val care: Care
    val voice: Voice
    val daily: Programs
    val lock: Guard
}

/** The films and files of the box (docs/api.md). An object with "error" in it says what is in the way, as a String does. */
interface Shelf {
    /** A number that changes with the list, and what is playing. */
    fun brief(): JSONObject
    fun all(): JSONObject
    /** Up to 25 seconds. */
    fun link(url: String, keep: String, place: String): JSONObject
    /** Something from a phone is about to come in pieces. [film]: it is the subtitle of that one. */
    fun begin(name: String, size: Long, keep: String, place: String, film: String): JSONObject
    fun piece(id: String, at: Long, b: ByteArray): JSONObject
    fun again(id: String): String?
    fun keep(id: String, keep: String): String?
    fun remove(id: String): String?
    fun picture(id: String, place: String, path: String): ByteArray?
    /** One of the three: a film, a file, or what an address leads to. */
    fun play(id: String, place: String, path: String, url: String, start: Boolean): String?
    fun player(what: String, n: Long): String?
    fun files(place: String, path: String): JSONObject
    fun removeFile(place: String, path: String): String?
    /** The user's own archive, from its item [from] on. */
    fun archive(from: Int, q: String, group: String): JSONObject
    /** One of it; null: it is not there any more. */
    fun archived(id: String): JSONObject?
    fun poster(id: String): ByteArray?
    /** Up to 25 seconds, as the one after it. An empty address takes the archive away. */
    fun archiveAt(url: String): JSONObject
    fun archiveAgain(): JSONObject
    /** Onto the box: this part, or with a [season] (from 0; -1: none) what of it is not seen yet. */
    fun archiveKeep(id: String, season: Int): JSONObject
}

/** The live TV, on a page of its own on the phones (docs/api.md). "error" in an answer, or a String: what is in the way. */
interface Live {
    fun groups(): JSONObject
    /** [scope]: one of the groups, or country:GB. In the order of the TV's own list. */
    fun channels(scope: String, q: String, from: Int): JSONObject
    fun logo(id: String): ByteArray?
    fun programmes(id: String): JSONObject
    /** Never starts it. */
    fun now(): JSONObject
    /** Up to 20 seconds. [scope] and [q]: the list it was chosen from, whose next one is then the TV's next one. */
    fun play(id: String, scope: String, q: String): String?
    fun act(what: String): String?
    fun favourite(id: String, on: Boolean): String?
}

/** YouTube on the phones (docs/api.md). The box asks for all of it. "error" in an answer, or a String: what is in the way. */
interface YouTube {
    fun all(): JSONObject
    /** Up to 25 seconds. */
    fun search(q: String): JSONObject
    fun channel(id: String): JSONObject
    fun picture(id: String): ByteArray?
    fun play(id: String): String?
    /** The video of that title, when it was opened from here lately. */
    fun seen(title: String): String?
    /** Put by for later, or no more. */
    fun keep(id: String, on: Boolean): String?
    fun mine(id: String, name: String, on: Boolean): JSONObject
    /** The channel an address, or an @name, is of. */
    fun mine(url: String): JSONObject
    /** Tried before it is kept; empty: none from now on. */
    fun key(key: String): String?
}

/** The VPN's servers for the phones (docs/api.md): no address, link or key of one is in an answer. "error" in one, or a String: what is in the way. */
interface Servers {
    fun now(): JSONObject
    fun list(): JSONObject
    /** Begins it; now() tells how it goes. */
    fun choose(id: String): String?
    /** Among these, or all where there are none. [only]: measured, and nothing is chosen. */
    fun fastest(of: List<String>, only: Boolean): String?
    fun favourite(id: String, on: Boolean): String?
    /** A server or a subscription by a name of the family's own; empty: the one it came with. */
    fun name(id: String, sub: String, name: String): String?
    /** Looks for another one by itself where the one in use stops working. */
    fun self(on: Boolean)
    /** With no question on the TV; [from]: the phone, for the word about it there. */
    fun add(text: String, from: String): JSONObject
    fun refresh(sub: String): String?
    /** One of the two. */
    fun remove(id: String, sub: String): String?
}

/** What is done with the files of the box and of its flashes, beyond playing them (docs/api.md). [place] and [path] as in Shelf; "error" in an answer, or a String: what is in the way. */
interface Cabinet {
    /** A number that changes with the files, and what is being moved now. */
    fun brief(): JSONObject
    fun list(place: String, path: String): JSONObject
    /** Up to 15 seconds. */
    fun find(place: String, q: String): JSONObject
    fun folder(place: String, path: String, name: String): String?
    fun rename(place: String, path: String, name: String): String?
    /** These begin it; brief() tells how it goes. */
    fun move(place: String, paths: List<String>, to: String, into: String, copy: Boolean): String?
    fun stop(): String?
    /** What was thrown away in the last week. */
    fun bin(): JSONObject
    fun throwAway(place: String, paths: List<String>): String?
    fun bringBack(ids: List<String>): String?
    /** For good; none named: all of it. */
    fun empty(ids: List<String>): String?
    /** Any file from a phone is about to come in pieces. */
    fun begin(place: String, path: String, name: String, size: Long): JSONObject
    fun piece(id: String, at: Long, b: ByteArray): JSONObject
    /** Up to [Api.PIECE] bytes of it from [at] on; null: it is not there. */
    fun take(place: String, path: String, at: Long): ByteArray?
}

/** All that makes this box what it is, in one locked file for a phone to keep (docs/api.md). */
interface Backup {
    fun about(): JSONObject
    /** Up to a minute. The answer has the code that opens it, this once. */
    fun make(photos: Boolean): JSONObject
    fun take(at: Long): ByteArray?
    /** A file comes back in pieces. */
    fun begin(size: Long): String?
    fun piece(at: Long, b: ByteArray): JSONObject
    /** What is in it, with nothing changed yet. */
    fun open(code: String): JSONObject
    /** The box becomes the one in it, and starts anew a moment after the answer. [by]: the phone that asked, which stays in. */
    fun restore(by: Pairing.Device): JSONObject
}

/** Looking after the box from afar (docs/api.md). A String? is null when done, else what is in the way. [phone]: its id among the paired ones. */
interface Care {
    /** A number that changes with the news, and what can be done here. */
    fun brief(): JSONObject
    /** The TV's picture is on. */
    val awake: Boolean
    fun all(phone: String): JSONObject
    /** Up to 20 seconds: the first news goes there before it is kept. */
    fun push(to: Push.Sub): String?
    /** No more news for this phone. */
    fun quiet(phone: String)
    /** It is told in this language from now on. */
    fun speaks(phone: String, language: String)
    /** Two seconds later. [by]: the name of the phone. */
    fun restart(by: String): String?
    fun close(pkg: String): String?
    /** What the one before the TV asks of this phone: to be called. Null: nothing. */
    fun call(phone: String): JSONObject?
    /** This one calls now. */
    fun answer(id: String, phone: String, name: String): String?
    /** Wakes the TV, or puts it to sleep. */
    fun power(on: Boolean): String?
}

/**
 * What somebody says to the one before the TV, or shows them (docs/api.md). [phone]: whose request it is, by its id; no other's are
 * known to it. "error" in an answer, or a String: what is in the way.
 */
interface Voice {
    /** A number that changes with every change of any of them. */
    val n: Long
    fun list(phone: String): JSONObject
    /** [from]: the phone's name. [seconds]: 0 where it does not know. */
    fun begin(phone: String, from: String, kind: String, size: Long, seconds: Int): JSONObject
    /** A written one, which has no pieces. */
    fun write(phone: String, from: String, text: String): JSONObject
    /** With the last one it is whole, and comes on the TV by itself. */
    fun piece(phone: String, id: String, at: Long, b: ByteArray): JSONObject
    fun again(phone: String, id: String): String?
    fun remove(phone: String, id: String): String?
}

/** What comes on the TV by itself at its hour, and the photos while nobody does anything (docs/api.md). */
interface Programs {
    /** A number that changes with every change of any of them. */
    val n: Long
    /** One that changes only when a phone changes the list, and not with what became of a programme; `all` tells it as n. */
    val edits: Long
    fun all(): JSONObject
    /** All of them; false, and nothing changes, when one is none, or when they were made of the list of other [edits] than those of now. */
    fun put(a: JSONArray?, of: Long? = null): Boolean
    fun has(id: String): Boolean
    /** This moment, with no question. Up to a minute. */
    fun now(id: String): String?
    /** Minutes; false: not those. */
    fun rest(after: Int): Boolean
    /** Whether it asks after a start about what was on before it. */
    fun again(on: Boolean)
    /** Somebody of the family does something with the TV. */
    fun somebody()
}

/** «قفل کودک» (docs/api.md): what does not open on the TV without leave. [phone]: an id among the paired ones. */
interface Guard {
    val lock: Lock
    /** For this phone: whether it is on, whether this one is a child's, and who asks for a leave. */
    fun brief(phone: String): JSONObject
    fun all(): JSONObject
    /** What of [o] is there; null when done. [by]: the phone that asks. */
    fun set(o: JSONObject, by: String): String?
    /** [of]: an app, [Lock.FILMS], [Lock.SETTINGS] or [Lock.ALL]. What the TV shows as shut opens with it. */
    fun leave(of: String, minutes: Int)
    fun end(of: String): Boolean
    /** To the one who asked. */
    fun no(id: String): String?
    /** Up to 10 seconds: the grown-ups' phones are told. */
    fun ask(of: String, phone: String, name: String): JSONObject
}

/**
 * The phones' requests (docs/api.md). Plain HTTP and JSON with nothing Android in it: the web server
 * brings them from the home network and Away from the relay, and the JVM tests reach it directly.
 */
class Api(private val box: Box, private val pairing: Pairing, private val reminders: Reminders, private val links: QuickLinks) {
    class Reply(val status: Int, val type: String, val body: ByteArray)

    /** A phone of this box: only what it sends is worth keeping. */
    fun knows(token: String?): Boolean = pairing.device(token) != null

    /** [by]: the phone, where something else than its key has shown who it is. */
    fun handle(method: String, path: String, query: Map<String, String>, token: String?, body: ByteArray, by: Pairing.Device? = null): Reply =
        Tongue.speaking(asked(query["lang"])) { answer(method, path, query, token, body, by) }

    private val sealed = Sealed()
    /** One that came by the relay locked, and goes back so. [far]: what is known of where it came from. */
    fun sealed(body: ByteArray, far: Map<String, String>): Reply {
        val a = sealed.open(body, pairing.hashes() + links.hashes()) ?: return error(401, tx("این گوشی هنوز وصل نشده", "This phone is not connected yet"))
        val r = if (!sealed.fresh(a)) Reply(425, "application/json", "{}".toByteArray())
            else try { handle(a.method, a.path, a.query + far, null, a.body, pairing.byHash(a.hash)) } catch (e: Exception) { error(500, tx("نشد", "That didn’t work")) }
        return Reply(200, "application/octet-stream", sealed.close(a, r))
    }

    private fun answer(method: String, path: String, query: Map<String, String>, token: String?, body: ByteArray, by: Pairing.Device?): Reply {
        val o = if (method == "POST" && path !in RAW) {
            val unread = { error(400, tx("درخواست خوانا نبود", "The request could not be read")) }
            // Android's reader calls itself for each bracket: with thousands of them that is no exception, and nobody above here would stop it
            try { JSONObject(String(body, Charsets.UTF_8).ifBlank { "{}" }) } catch (e: Exception) { return unread() } catch (e: StackOverflowError) { return unread() }
        } else JSONObject()
        val what = "$method $path"

        return try { Asker.of(Asker.PHONE) { answer(what, path, query, token, body, o, by) } } catch (l: Locked) {
            json(JSONObject().put("error", Lock.said(l.why, l.label)).put("locked", JSONObject().put("of", if (l.why == Lock.Why.APP) l.of else Lock.ALL).put("label", l.label).put("why", l.why.name.lowercase())), 423)
        }
    }

    private fun answer(what: String, path: String, query: Map<String, String>, token: String?, body: ByteArray, o: JSONObject, by: Pairing.Device?): Reply {
        when (what) {
            "POST /api/pair" -> {
                val code = o.optString("code")
                if (OUTSIDE in query && !Pairing.isInvitation(code)) return error(403, tx("وصل کردن گوشی تازه فقط در خانه و با وای‌فای باکس انجام می‌شود", "A new phone can only be connected at home, on the box’s Wi-Fi"))
                val t = pairing.pair(code, o.optString("name"))?.also { t -> if (!Pairing.isInvitation(code)) pairing.device(t)?.let { box.lock.lock.came(it.id) } }
                    ?: return error(403, if (Pairing.isInvitation(code)) tx("این دعوت دیگر کار نمی‌کند. یک دعوت تازه بگیر.", "This invitation no longer works. Ask for a new one.") else tx("کد درست نیست. کد روی تلویزیون را نگاه کن.", "That code is not right. Look at the code on the TV."))
                return json(JSONObject().put("token", t))
            }
            // a one-tap link: its code is the whole permission, and for its own steps only
            "GET /api/go" -> return links.find(query["c"])?.let { json(JSONObject().put("label", it.label)) } ?: error(404, GONE)
            "POST /api/go" -> return links.find(o.optString("c"))?.let { l -> if (!links.begins(l)) error(409, tx("این لینک همین حالا دارد کارش را می‌کند", "This link is doing its work right now")) else try { go(l) } finally { links.over(l) } } ?: error(404, GONE)
        }
        val me = by ?: pairing.device(token) ?: return error(401, tx("این گوشی هنوز وصل نشده", "This phone is not connected yet"))
        val kid = box.lock.lock.isKid(me.id)
        if (kid && what !in KIDS) return error(403, tx("این گوشی، گوشی بچه است. این کار از گوشی بزرگ‌ترها می‌شود.", "This is a child’s phone. A grown-up’s phone can do this."))
        if (what.startsWith("POST")) box.daily.somebody()

        return when (what) {
            // [owner]: to a phone app from before 0.4, which kept half of all this for one phone
            "GET /api/state" -> { box.care.speaks(me.id, asked(query["lang"])); json(box.state().put("lock", box.lock.brief(me.id)).put("care", box.care.brief()).put("call", box.care.call(me.id) ?: JSONObject.NULL).put("awake", box.care.awake).put("owner", !kid).put("theme", box.theme).put("letters", box.letters).put("seals", 1).put("lang", box.language).put("tiles", Tile.listJson(box.tiles().map { it.copy(label = it.shown) })).put("live", 1).put("youtube", 2).put("servers", 2).put("files", box.cabinet.brief()).put("backup", 1).put("voice", box.voice.n).put("daily", box.daily.n)
                // a child's phone has no page for these, and calls nobody
                .apply { if (kid) { for (k in listOf("care", "files", "backup", "voice", "daily")) remove(k); put("call", JSONObject.NULL) } }) }
            "GET /api/lock" -> json(box.lock.all())
            "POST /api/lock" -> unless(box.lock.set(o, me.id))
            "POST /api/lock/leave" -> {
                val of = o.opt("of") as? String; val minutes = if (o.optBoolean("night")) Lock.NIGHT else o.optInt("minutes")
                if (of == null || !Lock.isName(of) || minutes != Lock.NIGHT && minutes !in 1..720) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else { box.lock.leave(of, minutes); ok() }
            }
            "POST /api/lock/end" -> done(box.lock.end(o.optString("of")), tx("این دیگر باز نیست", "This is no longer open"))
            "POST /api/lock/no" -> unless(box.lock.no(o.optString("id")))
            "POST /api/lock/ask" -> (o.opt("of") as? String)?.takeIf(Lock::isName)?.let { json(box.lock.ask(it, me.id, me.name)) } ?: error(400, tx("درخواست خوانا نبود", "The request could not be read"))
            // a child's phone is a grown-up's from now on
            "POST /api/lock/pin" -> {
                val rests = box.lock.lock.waits()
                if (rests > 0) error(409, tx("رمز چند بار اشتباه بود. ${Note.lasted(rests)} دیگر دوباره بزن.", "The PIN was wrong several times. Try again in ${Note.lasted(rests)}."))
                else if (!box.lock.lock.opens(o.optString("pin"))) error(403, tx("این رمز درست نیست", "This PIN is not right")) else { box.lock.lock.grownUp(me.id); ok() }
            }
            "GET /api/apps" -> json(JSONObject().put("apps", box.apps()))
            "GET /api/icon" -> box.icon(query["pkg"] ?: "")?.let { Reply(200, "image/png", it) } ?: error(404, tx("آیکون پیدا نشد", "Icon not found"))
            "POST /api/key" -> {
                val k = Key.values().firstOrNull { it.name.equals(o.optString("key"), ignoreCase = true) } ?: return error(400, tx("این دکمه را نمی‌شناسم", "I don’t know this button"))
                done(box.key(k), tx("تلویزیون هنوز اجازه‌ی این دکمه را نداده", "The TV has not allowed this button yet"))
            }
            // through the relay its own way is longer than the wait, and its line is somebody's server
            "GET /api/screen" -> {
                val l = box.screen(query["after"]?.toLongOrNull() ?: 0, query["field"]?.toIntOrNull() ?: 0, if (query["far"] == "1") 8_000 else 20_000)
                // the picture as it is, behind one line about it: as text it is a third larger, and work for the box each time
                if (query["raw"] == "1") Reply(200, "application/octet-stream", "${l.about}\n".toByteArray() + (l.jpeg ?: ByteArray(0)))
                else json(l.about.put("jpeg", l.jpeg?.let(Base64.getEncoder()::encodeToString) ?: ""))
            }
            "POST /api/tap" -> {
                val x = o.optDouble("x"); val y = o.optDouble("y")
                if (x !in 0.0..1.0 || y !in 0.0..1.0) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else done(box.tap(x, y), tx("تلویزیون هنوز اجازه‌ی این کار را نداده", "The TV has not allowed this yet"))
            }
            "POST /api/text" -> done(box.type(o.optString("text").take(500)), tx("اول روی تلویزیون برو روی جای نوشتن", "First go to a text field on the TV"))
            "POST /api/open" -> unless(box.openApp(o.optString("pkg")))
            "POST /api/link" -> {
                val url = o.optString("url").trim()
                if (!Links.allowed(url)) error(400, tx("این لینک باز نمی‌شود", "This link can’t be opened")) else unless(box.openLink(url))
            }
            "POST /api/photos/show" -> unless(box.showPhotos())
            "POST /api/message" -> {
                val text = o.optString("text").trim().take(300)
                if (text.isEmpty()) error(400, tx("پیام خالی است", "The message is empty")) else unless(box.message(me.name, text, o.optBoolean("ring")))
            }
            "POST /api/clock" -> {
                val now = o.opt("now"); val zone = o.opt("zone")
                if ((now == null && zone == null) || (now != null && now !is Number) || (zone != null && zone !is String)) error(400, tx("درخواست خوانا نبود", "The request could not be read"))
                else if (box.setClock((now as? Number)?.toLong(), zone as? String)) ok() else error(400, tx("این ساعت درست نیست", "This time is not right"))
            }
            "GET /api/wifi" -> json(box.wifi())
            "POST /api/wifi" -> {
                val ssid = o.optString("ssid"); val pass = o.optString("pass")
                if (ssid.toByteArray().size !in 1..32) error(400, tx("اسم وای‌فای درست نیست", "The Wi-Fi name is not right"))
                else if (pass.isNotEmpty() && pass.length !in 8..63) error(400, tx("رمز وای‌فای باید ۸ تا ۶۳ حرف باشد", "A Wi-Fi password has 8 to 63 characters"))
                else unless(if (o.optBoolean("later")) box.laterWifi(ssid, pass) else box.joinWifi(ssid, pass))
            }
            "POST /api/wifi/forget" -> unless(box.forgetWifi(o.optString("ssid")))
            "POST /api/vpn" -> unless(box.vpn(o.optBoolean("on")))
            "POST /api/vpn/import" -> done(box.vpnImport(o.optString("text").trim()), tx("این لینک کانفیگ نیست", "This link is not a config"))
            "POST /api/vpn/bypass" -> { box.vpnBypass(o.optString("pkg"), o.optBoolean("bypass")); ok() }
            "GET /api/vpn" -> json(box.servers.now())
            "GET /api/vpn/servers" -> json(box.servers.list())
            "POST /api/vpn/choose" -> if (o.optString("id").isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.servers.choose(o.optString("id")))
            "POST /api/vpn/fastest", "POST /api/vpn/measure" -> {
                val of = o.optJSONArray("of")?.let { a -> List(minOf(a.length(), 5_000)) { a.optString(it) }.filter { it.isNotEmpty() } }
                if (of != null && of.isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.servers.fastest(of.orEmpty(), only = path.endsWith("/measure")))
            }
            "POST /api/vpn/fav" -> if (o.optString("id").isEmpty() || o.opt("on") !is Boolean) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.servers.favourite(o.optString("id"), o.getBoolean("on")))
            "POST /api/vpn/name" -> {
                val id = o.optString("id"); val sub = o.optString("sub")
                if (id.isEmpty() == sub.isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.servers.name(id, sub, o.optString("name").trim().take(200)))
            }
            "POST /api/vpn/self" -> if (o.opt("on") !is Boolean) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else { box.servers.self(o.getBoolean("on")); ok() }
            "POST /api/vpn/add" -> {
                val text = o.optString("text").trim()
                if (text.isEmpty() || text.length > 200_000) error(400, tx("این لینک کانفیگ نیست", "This link is not a config")) else unlessError(box.servers.add(text, me.name))
            }
            "POST /api/vpn/refresh" -> if (o.optString("sub").isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.servers.refresh(o.optString("sub")))
            "POST /api/vpn/remove" -> {
                val id = o.optString("id"); val sub = o.optString("sub")
                if (id.isEmpty() == sub.isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.servers.remove(id, sub))
            }
            "GET /api/youtube" -> json(box.youtube.all())
            "GET /api/youtube/search" -> (query["q"] ?: "").trim().take(100).let { if (it.isEmpty()) error(400, tx("چیزی ننوشته‌ای", "You haven’t written anything")) else unlessError(box.youtube.search(it)) }
            "GET /api/youtube/channel" -> unlessError(box.youtube.channel(query["id"] ?: ""))
            "GET /api/youtube/picture" -> box.youtube.picture(query["id"] ?: "")?.let { Reply(200, "image/jpeg", it) } ?: error(404, tx("تصویر ندارد", "It has no picture"))
            "POST /api/youtube/play" -> unless(box.youtube.play(o.optString("id")))
            "POST /api/youtube/keep" -> if (o.opt("on") !is Boolean) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.youtube.keep(o.optString("id"), o.getBoolean("on")))
            "POST /api/youtube/channels" -> unlessError(if (o.has("url")) box.youtube.mine(o.optString("url").trim()) else box.youtube.mine(o.optString("id"), o.optString("name").trim().take(100), o.optBoolean("on")))
            "POST /api/youtube/key" -> unless(box.youtube.key(o.optString("key").trim()))
            "POST /api/language" -> o.optString("lang").let { if (it !in Tongue.ALL) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else { box.language = it; ok() } }
            "POST /api/theme" -> {
                val n = o.opt("theme") as? Number
                if (n == null || n.toInt() !in THEMES || n.toDouble() != n.toInt().toDouble()) error(400, tx("شماره‌ی تم باید عددی صحیح بین ۱ و ۹ باشد", "The theme must be a whole number from 1 to 9"))
                else { box.theme = n.toInt(); ok() }
            }
            "POST /api/letters" -> (o.opt("size") as? Int).let { if (it == null || it !in Letters.SIZES) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else { box.letters = it; ok() } }
            "POST /api/tiles" -> {
                val t = Tile.parseList(o.optJSONArray("tiles"))
                if (t == null) error(400, tx("حداکثر ${Tile.MAX} کاشی، هر کدام با نام", "At most ${Tile.MAX} tiles, each with a name")) else { box.saveTiles(t); ok() }
            }
            "POST /api/setup" -> unless(box.setup(o.optString("what")))
            "GET /api/access" -> json(box.access())
            "POST /api/now" -> {
                val what = o.optString("do"); val pkg = o.optString("pkg")
                val ms = if (what == "seek") o.opt("to") else if (what == "by") o.opt("ms") else 0
                if (what !in NOW || pkg.isEmpty() || ms !is Number || (what == "seek" && ms.toLong() < 0)) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.now(what, ms.toLong(), pkg))
            }
            "POST /api/install" -> {
                val url = o.optString("url").trim()
                if (!Links.allowed(url)) error(400, tx("این نشانی فایل نیست", "This address is not a file"))
                else if (!Links.safe(url)) error(400, tx("برنامه فقط از نشانی‌ای نصب می‌شود که با https شروع شود", "An app is only installed from an address that starts with https")) else unless(box.install(url))
            }
            "POST /api/update" -> unless(box.update())
            "POST /api/update/later" -> { box.updateLater(); ok() }
            "GET /api/about" -> json(box.about())
            "GET /api/usage" -> box.usage()?.let(::json) ?: error(409, tx("این باکس نمی‌گوید چقدر اینترنت مصرف کرده", "This box doesn’t tell how much internet it has used"))
            "POST /api/update/auto" -> { box.autoUpdate(o.optBoolean("on")); ok() }
            "GET /api/films" -> json(box.films.all())
            "POST /api/films/link" -> {
                val url = o.optString("url").trim()
                if (!Links.allowed(url)) error(400, tx("این نشانی درست نیست", "This address is not right")) else unlessError(box.films.link(url, o.optString("keep"), o.optString("place", Films.BOX)))
            }
            "POST /api/films/new" -> {
                val name = o.optString("name").trim(); val size = o.optLong("size")
                if (name.isEmpty() || size <= 0) error(400, tx("این فایل خالی است", "This file is empty")) else unlessError(box.films.begin(name, size, o.optString("keep"), o.optString("place", Films.BOX), o.optString("film")))
            }
            "POST /api/films/piece" -> {
                val at = query["at"]?.toLongOrNull()
                if (at == null || at < 0) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unlessError(box.films.piece(query["id"] ?: "", at, body))
            }
            "POST /api/films/again" -> unless(box.films.again(o.optString("id")))
            "POST /api/films/keep" -> unless(box.films.keep(o.optString("id"), o.optString("keep")))
            "POST /api/films/remove" -> unless(box.films.remove(o.optString("id")))
            "GET /api/films/picture" -> box.films.picture(query["id"] ?: "", query["place"] ?: "", query["path"] ?: "")?.let { Reply(200, "image/jpeg", it) } ?: error(404, tx("تصویر ندارد", "It has no picture"))
            "POST /api/films/play" -> {
                val url = o.optString("url").trim()
                if (url.isNotEmpty() && !Links.allowed(url)) error(400, tx("این نشانی درست نیست", "This address is not right"))
                else unless(box.films.play(o.optString("id"), o.optString("place"), o.optString("path"), url, o.optBoolean("start")))
            }
            "GET /api/archive" -> json(box.films.archive(query["from"]?.toIntOrNull() ?: 0, (query["q"] ?: "").trim().take(100), (query["group"] ?: "").take(40)))
            "GET /api/archive/item" -> box.films.archived(query["id"] ?: "")?.let(::json) ?: error(404, tx("این دیگر در آرشیو نیست", "This is no longer in the archive"))
            "GET /api/archive/picture" -> box.films.poster(query["id"] ?: "")?.let { Reply(200, "image/jpeg", it) } ?: error(404, tx("تصویر ندارد", "It has no picture"))
            "POST /api/archive" -> {
                val url = o.optString("url").trim()
                if (o.opt("url") !is String || url.isNotEmpty() && !Links.allowed(url)) error(400, tx("این نشانی درست نیست", "This address is not right")) else unlessError(box.films.archiveAt(url))
            }
            // where Kashi Film finds its server; empty: it is taken away
            "POST /api/vod" -> if (o.opt("url") !is String || o.optString("url").length > 300) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.vodAt(o.optString("url").trim()))
            "POST /api/archive/look" -> unlessError(box.films.archiveAgain())
            "POST /api/archive/keep" -> unlessError(box.films.archiveKeep(o.optString("id"), o.optInt("season", -1)))
            "POST /api/player" -> unless(box.films.player(o.optString("do"), if (o.has("to")) o.optLong("to") else if (o.has("ms")) o.optLong("ms") else o.optLong("n")))
            "GET /api/files" -> unlessError(box.films.files(query["place"] ?: "", query["path"] ?: ""))
            "POST /api/files/remove" -> if (o.optString("path").isBlank()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.films.removeFile(o.optString("place"), o.optString("path")))
            "GET /api/files/list" -> unlessError(box.cabinet.list(query["place"] ?: "", query["path"] ?: ""))
            "GET /api/files/find" -> (query["q"] ?: "").trim().take(100).let { if (it.isEmpty()) error(400, tx("چیزی ننوشته‌ای", "You haven’t written anything")) else unlessError(box.cabinet.find(query["place"] ?: "", it)) }
            "GET /api/files/take" -> query["at"]?.toLongOrNull()?.takeIf { it >= 0 }?.let { at -> piece(box.cabinet.take(query["place"] ?: "", query["path"] ?: "", at)) } ?: error(400, tx("درخواست خوانا نبود", "The request could not be read"))
            "GET /api/files/bin" -> unlessError(box.cabinet.bin())
            "POST /api/files/folder" -> unless(box.cabinet.folder(o.optString("place"), o.optString("path"), o.optString("name").trim()))
            "POST /api/files/name" -> if (o.optString("path").isBlank()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.cabinet.rename(o.optString("place"), o.optString("path"), o.optString("name").trim()))
            "POST /api/files/move" -> texts(o, "paths").let { if (it.isEmpty()) error(400, tx("چیزی انتخاب نشده", "Nothing is selected")) else unless(box.cabinet.move(o.optString("place"), it, o.optString("to"), o.optString("into"), o.optBoolean("copy"))) }
            "POST /api/files/stop" -> unless(box.cabinet.stop())
            "POST /api/files/throw" -> texts(o, "paths").let { if (it.isEmpty()) error(400, tx("چیزی انتخاب نشده", "Nothing is selected")) else unless(box.cabinet.throwAway(o.optString("place"), it)) }
            "POST /api/files/back" -> texts(o, "ids").let { if (it.isEmpty()) error(400, tx("چیزی انتخاب نشده", "Nothing is selected")) else unless(box.cabinet.bringBack(it)) }
            "POST /api/files/empty" -> if (!o.optBoolean("all") && texts(o, "ids").isEmpty()) error(400, tx("چیزی انتخاب نشده", "Nothing is selected")) else unless(box.cabinet.empty(if (o.optBoolean("all")) emptyList() else texts(o, "ids")))
            "POST /api/files/new" -> {
                val name = o.optString("name").trim(); val size = o.optLong("size")
                if (name.isEmpty() || size <= 0) error(400, tx("این فایل خالی است", "This file is empty")) else unlessError(box.cabinet.begin(o.optString("place"), o.optString("path"), name, size))
            }
            "POST /api/files/piece" -> {
                val at = query["at"]?.toLongOrNull()
                if (at == null || at < 0) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unlessError(box.cabinet.piece(query["id"] ?: "", at, body))
            }
            "GET /api/backup" -> json(box.backup.about())
            "POST /api/backup/make" -> unlessError(box.backup.make(o.optBoolean("photos")))
            "GET /api/backup/take" -> query["at"]?.toLongOrNull()?.takeIf { it >= 0 }?.let { piece(box.backup.take(it)) } ?: error(400, tx("درخواست خوانا نبود", "The request could not be read"))
            "POST /api/backup/new" -> if (o.optLong("size") <= 0) error(400, tx("این فایل خالی است", "This file is empty")) else unless(box.backup.begin(o.optLong("size")))
            "POST /api/backup/piece" -> {
                val at = query["at"]?.toLongOrNull()
                if (at == null || at < 0) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unlessError(box.backup.piece(at, body))
            }
            "POST /api/backup/open" -> unlessError(box.backup.open(o.optString("code")))
            "POST /api/backup/restore" -> unlessError(box.backup.restore(me))
            "GET /api/care" -> json(box.care.all(me.id))
            "POST /api/care/push" ->
                if (o.optString("endpoint").isEmpty()) { box.care.quiet(me.id); ok() }
                else Push.read(me.id, o, asked(query["lang"]))?.let { unless(box.care.push(it)) } ?: error(400, tx("این گوشی نشانی درستی برای خبرها نداد", "This phone gave no right address for the news"))
            "POST /api/care/restart" -> unless(box.care.restart(me.name))
            "POST /api/care/close" -> o.optString("pkg").let { if (!APP.matches(it)) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.care.close(it)) }
            "POST /api/power" -> if (o.opt("on") !is Boolean) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.care.power(o.getBoolean("on")))
            "POST /api/call/answer" -> unless(box.care.answer(o.optString("id"), me.id, me.name))
            "GET /api/voice" -> json(box.voice.list(me.id))
            "POST /api/voice/new" -> {
                val kind = o.optString("kind"); val size = o.optLong("size")
                if (kind == VoiceMail.TEXT) o.optString("text").trim().take(300).let { if (it.isEmpty()) error(400, tx("پیام خالی است", "The message is empty")) else unlessError(box.voice.write(me.id, me.name, it)) }
                else if (kind != VoiceMail.SOUND && kind != VoiceMail.VIDEO) error(400, tx("درخواست خوانا نبود", "The request could not be read"))
                else if (size <= 0) error(400, tx("این پیام خالی است", "This message is empty")) else unlessError(box.voice.begin(me.id, me.name, kind, size, o.optInt("seconds")))
            }
            "POST /api/voice/piece" -> {
                val at = query["at"]?.toLongOrNull()
                if (at == null || at < 0) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unlessError(box.voice.piece(me.id, query["id"] ?: "", at, body))
            }
            "POST /api/voice/again" -> unless(box.voice.again(me.id, o.optString("id")))
            "POST /api/voice/remove" -> unless(box.voice.remove(me.id, o.optString("id")))
            "GET /api/daily" -> json(box.daily.all())
            // [n]: of which list it was made; a phone from before v0.22 does not say
            "POST /api/daily" -> {
                val of = if (o.isNull("n")) null else o.optLong("n")
                if (box.daily.put(o.optJSONArray("programs"), of)) ok()
                else if (of != null && of != box.daily.edits) json(JSONObject().put("error", tx("یک گوشی دیگر همین حالا این فهرست را عوض کرد. دوباره بزن.", "Another phone has just changed this list. Try again.")).put("n", box.daily.edits).put("changed", true), 409)
                else error(409, tx("هر برنامه ساعت و اسم و چیزی برای پخش می‌خواهد، حداکثر ${Daily.MAX} تا", "Each one needs a time, a name and something to play, and there can be at most ${Daily.MAX}"))
            }
            "POST /api/daily/now" -> o.optString("id").let { if (box.daily.has(it)) unless(box.daily.now(it)) else error(404, tx("این برنامه دیگر نیست", "This one is no longer there")) }
            "POST /api/daily/rest" -> if (box.daily.rest(o.optInt("after", -1))) ok() else error(400, tx("درخواست خوانا نبود", "The request could not be read"))
            "POST /api/daily/again" -> { box.daily.again(o.optBoolean("on")); ok() }
            "GET /api/live/groups" -> unlessError(box.live.groups())
            "GET /api/live/channels" -> unlessError(box.live.channels(query["in"] ?: "", query["q"] ?: "", query["from"]?.toIntOrNull()?.coerceAtLeast(0) ?: 0))
            "GET /api/live/logo" -> box.live.logo(query["id"] ?: "")?.let { Reply(200, "image/png", it) } ?: error(404, tx("لوگو ندارد", "It has no logo"))
            "GET /api/live/programmes" -> unlessError(box.live.programmes(query["id"] ?: ""))
            "GET /api/live/now" -> unlessError(box.live.now())
            "POST /api/live/play" -> if (o.optString("id").isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.live.play(o.optString("id"), o.optString("in"), o.optString("q")))
            "POST /api/live/do" -> if (o.optString("what") !in LIVE) error(400, tx("این دکمه را نمی‌شناسم", "I don’t know this button")) else unless(box.live.act(o.optString("what")))
            "POST /api/live/fav" -> if (o.optString("id").isEmpty()) error(400, tx("درخواست خوانا نبود", "The request could not be read")) else unless(box.live.favourite(o.optString("id"), o.optBoolean("on")))
            "GET /api/photos" -> json(JSONObject().put("photos", JSONArray(box.photos())))
            "GET /api/photo" -> box.photo(query["name"] ?: "", query["small"] == "1")?.let { Reply(200, "image/jpeg", it) } ?: error(404, tx("عکس پیدا نشد", "Photo not found"))
            "POST /api/photo" -> unless(box.addPhoto(body))
            "POST /api/photos/remove" -> done(box.removePhoto(o.optString("name")), tx("عکس پیدا نشد", "Photo not found"))
            "GET /api/reminders" -> box.clock().let { (day, minute) -> json(JSONObject().put("reminders", reminders.json(day, minute))) }
            "POST /api/reminders" -> {
                val (day, minute) = box.clock()
                done(reminders.put(o.optJSONArray("reminders"), day, minute), tx("هر یادآور متن و ساعت می‌خواهد، حداکثر ${Reminders.MAX} تا", "Each reminder needs a text and a time, and there can be at most ${Reminders.MAX}"))
            }
            "POST /api/reminders/now" -> reminders.find(o.optString("id"))?.let { unless(box.remind(it)) } ?: error(404, tx("این یادآور دیگر نیست", "This reminder is no longer there"))
            "GET /api/links" -> json(JSONObject().put("links", links.json()))
            "POST /api/links" -> links.add(o.optString("label"), o.optJSONArray("steps"), o.optInt("days", 7), o.optBoolean("once"), me.name)
                ?.let { json(JSONObject().put("code", it.code)) } ?: error(400, tx("این لینک ساخته نشد. نام و کارش را نگاه کن.", "This link could not be made. Check its name and what it does."))
            "POST /api/links/remove" -> done(links.remove(o.optString("code")), GONE)
            "POST /api/away" -> {
                val url = o.optString("url").trim().trimEnd('/')
                if (url.isNotEmpty() && !Away.allowed(url)) error(400, tx("نشانی باید با https شروع شود", "The address must start with https")) else unless(box.away(url, o.optString("key").trim()))
            }
            "POST /api/invite" -> json(JSONObject().put("code", pairing.invite()))
            "GET /api/devices" -> json(JSONObject().put("devices", JSONArray(pairing.devices().map {
                JSONObject().put("id", it.id).put("name", it.name).put("me", it.id == me.id)
            })))
            "POST /api/devices/remove" -> done(pairing.remove(o.optString("id"), me).also { if (it) box.lock.lock.only(pairing.devices().map { d -> d.id }.toSet()) }, tx("این گوشی را نمی‌شود حذف کرد", "This phone can’t be removed"))
            else -> error(404, tx("پیدا نشد", "Not found"))
        }
    }

    /** An APK from a phone at home, too large to be held in memory. */
    fun installFile(token: String?, apk: InputStream, size: Long, lang: String? = null): Reply = Tongue.speaking(asked(lang)) { installed(token, apk, size) }

    private fun installed(token: String?, apk: InputStream, size: Long): Reply {
        val me = pairing.device(token) ?: return error(401, tx("این گوشی هنوز وصل نشده", "This phone is not connected yet"))
        if (box.lock.lock.isKid(me.id)) return error(403, tx("این گوشی، گوشی بچه است. این کار از گوشی بزرگ‌ترها می‌شود.", "This is a child’s phone. A grown-up’s phone can do this."))
        return if (size <= 0) error(400, tx("فایل خالی است", "The file is empty")) else unless(box.installFile(apk, size))
    }

    private fun go(link: QuickLinks.Link): Reply {
        for (s in link.steps) {
            val inTheWay = when (s.kind) {
                Step.VPN -> box.vpn(true) ?: if (box.vpnUp(40)) null else tx("اینترنت آزاد وصل نشد. کمی بعد دوباره بزن.", "The VPN did not connect. Try again in a moment.")
                Step.APP -> box.openApp(s.value)
                Step.LINK -> box.openLink(s.value)
                Step.PHOTOS -> box.showPhotos()
                else -> box.message(link.from, s.value, ring = false)
            }
            if (inTheWay != null) return error(409, inTheWay)
        }
        links.used(link)
        return ok()
    }

    private fun texts(o: JSONObject, name: String): List<String> = o.optJSONArray(name)?.let { a -> (0 until minOf(a.length(), 500)).map { a.optString(it) }.filter { it.isNotBlank() } }.orEmpty()
    private fun piece(b: ByteArray?) = if (b != null) Reply(200, "application/octet-stream", b) else error(404, tx("این فایل دیگر نیست", "This file is no longer there"))
    private fun ok() = json(JSONObject().put("ok", true))
    private fun unless(inTheWay: String?) = if (inTheWay == null) ok() else error(409, inTheWay)
    private fun unlessError(o: JSONObject) = json(o, if (o.has("error")) 409 else 200)
    private fun done(worked: Boolean, otherwise: String) = if (worked) ok() else error(409, otherwise)

    companion object {
        const val DEFAULT_THEME = 9
        /** In a request's query when it does not come from this home, by whichever way. */
        const val OUTSIDE = "outside"
        val THEMES = 1..9
        val NOW = setOf("toggle", "play", "pause", "next", "prev", "seek", "by")
        val LIVE = setOf("next", "prev", "last", "toggle", "source", "record", "stop", "recordings", "guide", "settings")
        /** The name of an app, with nothing in it that a shell could take for more. */
        val APP = Regex("[A-Za-z][A-Za-z0-9_]{0,99}(\\.[A-Za-z][A-Za-z0-9_]{0,99}){1,9}")
        /** What a child's phone may: see what there is, and put it on the TV as far as the lock lets it. Nothing of it changes the box, and it reads nobody's files or messages. */
        val KIDS = setOf("GET /api/state", "GET /api/apps", "GET /api/icon", "GET /api/screen", "POST /api/key", "POST /api/tap", "POST /api/text", "POST /api/open", "POST /api/link", "POST /api/now",
            "GET /api/photos", "GET /api/photo", "POST /api/photos/show", "GET /api/youtube", "GET /api/youtube/search", "GET /api/youtube/channel", "GET /api/youtube/picture", "POST /api/youtube/play", "POST /api/youtube/keep",
            "GET /api/films", "GET /api/films/picture", "POST /api/films/play", "GET /api/archive", "GET /api/archive/item", "GET /api/archive/picture", "POST /api/player",
            "GET /api/live/groups", "GET /api/live/channels", "GET /api/live/logo", "GET /api/live/programmes", "GET /api/live/now", "POST /api/live/play", "POST /api/live/do", "POST /api/live/fav",
            "POST /api/lock/ask", "POST /api/lock/pin")
        /** What these bring is not JSON. */
        /** Without a key: there a code of their own is what counts. */
        val OPEN = setOf("/api/pair", "/api/go")
        val RAW = setOf("/api/photo", "/api/films/piece", "/api/files/piece", "/api/backup/piece", "/api/voice/piece")
        /** The most a phone gets of a file at once. */
        const val PIECE = 1 shl 20
        private val GONE get() = tx("این لینک دیگر کار نمی‌کند", "This link no longer works")

        /** A phone that says no language is a Persian one: so are all from before 0.13. */
        fun asked(lang: String?) = lang?.takeIf { it in Tongue.ALL } ?: Tongue.FA

        fun json(o: JSONObject, status: Int = 200) = Reply(status, "application/json; charset=utf-8", o.toString().toByteArray())
        fun error(status: Int, text: String) = json(JSONObject().put("error", text), status)
    }
}
