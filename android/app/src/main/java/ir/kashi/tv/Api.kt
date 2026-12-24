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
    /** Waits up to [ms] for a picture of the TV after number [after], or for another place to write in than [field] is the number of. */
    fun screen(after: Long, field: Int, ms: Long): Look
    /** [about]: its number and the place to write in; [jpeg]: null when there is no new one to see. */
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
    fun message(from: String, text: String)
    fun setup(what: String): String?
    /** These two begin it; how it goes is in state().install. */
    fun install(url: String): String?
    fun update(): String?
    /** Kashi brings its new versions itself, at night. */
    fun autoUpdate(on: Boolean)
    fun installFile(apk: InputStream, size: Long): String?
    fun photos(): List<String>
    fun photo(name: String, small: Boolean): ByteArray?
    fun addPhoto(jpeg: ByteArray): String?
    fun removePhoto(name: String): Boolean
    fun showPhotos(): String?
    /** The relay to use from now on; an empty [url]: none. */
    fun away(url: String, key: String): String?
    /** Today and the minute of the day, by the TV's clock. */
    fun clock(): Pair<Long, Int>
}

/**
 * The phones' requests (docs/api.md). Plain HTTP and JSON with nothing Android in it: the web server
 * brings them from the home network and Away from the relay, and the JVM tests reach it directly.
 */
class Api(private val box: Box, private val pairing: Pairing, private val reminders: Reminders, private val links: QuickLinks) {
    class Reply(val status: Int, val type: String, val body: ByteArray)

    fun handle(method: String, path: String, query: Map<String, String>, token: String?, body: ByteArray): Reply {
        val o = if (method == "POST" && path != "/api/photo") {
            try { JSONObject(String(body, Charsets.UTF_8).ifBlank { "{}" }) } catch (e: Exception) { return error(400, "درخواست خوانا نبود") }
        } else JSONObject()
        val what = "$method $path"

        when (what) {
            "POST /api/pair" -> {
                val t = pairing.pair(o.optString("code"), o.optString("name")) ?: return error(403, "کد درست نیست. کد روی تلویزیون را نگاه کن.")
                return json(JSONObject().put("token", t))
            }
            // a one-tap link: its code is the whole permission, and for its own steps only
            "GET /api/go" -> return links.find(query["c"])?.let { json(JSONObject().put("label", it.label)) } ?: error(404, GONE)
            "POST /api/go" -> return links.find(o.optString("c"))?.let { go(it) } ?: error(404, GONE)
        }
        val me = pairing.device(token) ?: return error(401, "این گوشی هنوز وصل نشده")

        return when (what) {
            "GET /api/state" -> json(box.state().put("owner", me.owner).put("theme", box.theme).put("tiles", Tile.listJson(box.tiles())))
            "GET /api/apps" -> json(JSONObject().put("apps", box.apps()))
            "GET /api/icon" -> box.icon(query["pkg"] ?: "")?.let { Reply(200, "image/png", it) } ?: error(404, "آیکون پیدا نشد")
            "POST /api/key" -> {
                val k = Key.values().firstOrNull { it.name.equals(o.optString("key"), ignoreCase = true) } ?: return error(400, "این دکمه را نمی‌شناسم")
                done(box.key(k), "تلویزیون هنوز اجازه‌ی این دکمه را نداده")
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
                if (x !in 0.0..1.0 || y !in 0.0..1.0) error(400, "درخواست خوانا نبود") else done(box.tap(x, y), "تلویزیون هنوز اجازه‌ی این کار را نداده")
            }
            "POST /api/text" -> done(box.type(o.optString("text").take(500)), "اول روی تلویزیون برو روی جای نوشتن")
            "POST /api/open" -> unless(box.openApp(o.optString("pkg")))
            "POST /api/link" -> {
                val url = o.optString("url").trim()
                if (!Links.allowed(url)) error(400, "این لینک باز نمی‌شود") else unless(box.openLink(url))
            }
            "POST /api/photos/show" -> unless(box.showPhotos())
            "POST /api/message" -> {
                val text = o.optString("text").trim().take(300)
                if (text.isEmpty()) error(400, "پیام خالی است") else { box.message(me.name, text); ok() }
            }
            // anyone may bring the internet back; turning it off is the owner's
            "POST /api/vpn" -> {
                val on = o.optBoolean("on")
                if (!on && !me.owner) ownerOnly() else unless(box.vpn(on))
            }
            else -> if (me.owner) owner(what, query, o, body, me) else if (what in OWNERS) ownerOnly() else error(404, "پیدا نشد")
        }
    }

    private fun owner(what: String, query: Map<String, String>, o: JSONObject, body: ByteArray, me: Pairing.Device): Reply = when (what) {
        "POST /api/vpn/import" -> done(box.vpnImport(o.optString("text").trim()), "این لینک کانفیگ نیست")
        "POST /api/vpn/bypass" -> { box.vpnBypass(o.optString("pkg"), o.optBoolean("bypass")); ok() }
        "POST /api/theme" -> {
            val n = o.opt("theme") as? Number
            if (n == null || n.toInt() !in THEMES || n.toDouble() != n.toInt().toDouble()) error(400, "شماره‌ی تم باید عددی صحیح بین ۱ و ۹ باشد")
            else { box.theme = n.toInt(); ok() }
        }
        "POST /api/tiles" -> {
            val t = Tile.parseList(o.optJSONArray("tiles"))
            if (t == null) error(400, "حداکثر ${Tile.MAX} کاشی، هر کدام با نام") else { box.saveTiles(t); ok() }
        }
        "POST /api/setup" -> unless(box.setup(o.optString("what")))
        "POST /api/install" -> {
            val url = o.optString("url").trim()
            if (!Links.allowed(url)) error(400, "این نشانی فایل نیست") else unless(box.install(url))
        }
        "POST /api/update" -> unless(box.update())
        "POST /api/update/auto" -> { box.autoUpdate(o.optBoolean("on")); ok() }
        "GET /api/photos" -> json(JSONObject().put("photos", JSONArray(box.photos())))
        "GET /api/photo" -> box.photo(query["name"] ?: "", query["small"] == "1")?.let { Reply(200, "image/jpeg", it) } ?: error(404, "عکس پیدا نشد")
        "POST /api/photo" -> unless(box.addPhoto(body))
        "POST /api/photos/remove" -> done(box.removePhoto(o.optString("name")), "عکس پیدا نشد")
        "GET /api/reminders" -> json(JSONObject().put("reminders", reminders.json(box.clock().first)))
        "POST /api/reminders" -> {
            val (day, minute) = box.clock()
            done(reminders.put(o.optJSONArray("reminders"), day, minute), "هر یادآور متن و ساعت می‌خواهد، حداکثر ${Reminders.MAX} تا")
        }
        "GET /api/links" -> json(JSONObject().put("links", links.json()))
        "POST /api/links" -> links.add(o.optString("label"), o.optJSONArray("steps"), o.optInt("days", 7), o.optBoolean("once"), me.name)
            ?.let { json(JSONObject().put("code", it.code)) } ?: error(400, "این لینک ساخته نشد. نام و کارش را نگاه کن.")
        "POST /api/links/remove" -> done(links.remove(o.optString("code")), GONE)
        "POST /api/away" -> {
            val url = o.optString("url").trim().trimEnd('/')
            if (url.isNotEmpty() && !Away.allowed(url)) error(400, "نشانی باید با https شروع شود") else unless(box.away(url, o.optString("key").trim()))
        }
        "GET /api/devices" -> json(JSONObject().put("devices", JSONArray(pairing.devices().map {
            JSONObject().put("id", it.id).put("name", it.name).put("owner", it.owner).put("me", it.id == me.id)
        })))
        "POST /api/devices/remove" -> done(pairing.remove(o.optString("id"), me), "این گوشی را نمی‌شود حذف کرد")
        else -> error(404, "پیدا نشد")
    }

    /** An APK from a phone at home, too large to be held in memory. */
    fun installFile(token: String?, apk: InputStream, size: Long): Reply {
        val me = pairing.device(token) ?: return error(401, "این گوشی هنوز وصل نشده")
        return if (!me.owner) ownerOnly() else if (size <= 0) error(400, "فایل خالی است") else unless(box.installFile(apk, size))
    }

    private fun go(link: QuickLinks.Link): Reply {
        for (s in link.steps) {
            val inTheWay = when (s.kind) {
                Step.VPN -> box.vpn(true) ?: if (box.vpnUp(40)) null else "اینترنت آزاد وصل نشد. کمی بعد دوباره بزن."
                Step.APP -> box.openApp(s.value)
                Step.LINK -> box.openLink(s.value)
                Step.PHOTOS -> box.showPhotos()
                else -> { box.message(link.from, s.value); null }
            }
            if (inTheWay != null) return error(409, inTheWay)
        }
        links.used(link)
        return ok()
    }

    private fun ownerOnly() = error(403, "این کار با گوشی مدیر انجام می‌شود")
    private fun ok() = json(JSONObject().put("ok", true))
    private fun unless(inTheWay: String?) = if (inTheWay == null) ok() else error(409, inTheWay)
    private fun done(worked: Boolean, otherwise: String) = if (worked) ok() else error(409, otherwise)

    companion object {
        const val DEFAULT_THEME = 9
        val THEMES = 1..9
        private const val GONE = "این لینک دیگر کار نمی‌کند"
        /** Said to a family phone as not theirs, rather than as not there. */
        private val OWNERS = setOf("vpn/import", "vpn/bypass", "tiles", "theme", "setup", "install", "update", "update/auto", "photo", "photos/remove", "reminders", "links", "links/remove", "away", "devices/remove")
            .map { "POST /api/$it" }.toSet() + listOf("photos", "photo", "reminders", "links", "devices").map { "GET /api/$it" }

        fun json(o: JSONObject, status: Int = 200) = Reply(status, "application/json; charset=utf-8", o.toString().toByteArray())
        fun error(status: Int, text: String) = json(JSONObject().put("error", text), status)
    }
}
