package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject

enum class Key { UP, DOWN, LEFT, RIGHT, OK, BACK, HOME, PLAY, VOLUP, VOLDOWN, MUTE }

/** What a phone can ask of the box. AndroidBox is the real one; the tests have their own. */
interface Box {
    fun state(): JSONObject
    fun key(k: Key): Boolean
    fun type(text: String): Boolean
    fun apps(): JSONArray
    fun icon(pkg: String): ByteArray?
    /** Null when done, else what is in the way, said to the user — these three. */
    fun openApp(pkg: String): String?
    fun openLink(url: String): String?
    fun vpn(on: Boolean): String?
    fun vpnImport(text: String): Boolean
    fun vpnBypass(pkg: String, bypass: Boolean)
    fun tiles(): List<Tile>
    fun saveTiles(tiles: List<Tile>)
    fun message(from: String, text: String)
    fun setup(what: String): Boolean
}

/**
 * The phone's requests (docs/api.md). Plain HTTP and JSON with nothing Android in it: the JVM tests
 * reach it, and IRNetFree's relay, which carries HTTP requests, can carry these later unchanged.
 */
class Api(private val box: Box, private val pairing: Pairing) {
    class Reply(val status: Int, val type: String, val body: ByteArray)

    fun handle(method: String, path: String, query: Map<String, String>, token: String?, body: String): Reply {
        val o = if (method == "POST") {
            try { JSONObject(body.ifBlank { "{}" }) } catch (e: Exception) { return error(400, "درخواست خوانا نبود") }
        } else JSONObject()

        if (path == "/api/pair" && method == "POST") {
            val t = pairing.pair(o.optString("code"), o.optString("name")) ?: return error(403, "کد درست نیست. کد روی تلویزیون را نگاه کن.")
            return json(JSONObject().put("token", t))
        }
        val me = pairing.device(token) ?: return error(401, "این گوشی هنوز وصل نشده")

        return when ("$method $path") {
            "GET /api/state" -> json(box.state().put("owner", me.owner).put("tiles", Tile.listJson(box.tiles())))
            "GET /api/apps" -> json(JSONObject().put("apps", box.apps()))
            "GET /api/icon" -> box.icon(query["pkg"] ?: "")?.let { Reply(200, "image/png", it) } ?: error(404, "آیکون پیدا نشد")
            "POST /api/key" -> {
                val k = Key.values().firstOrNull { it.name.equals(o.optString("key"), ignoreCase = true) } ?: return error(400, "این دکمه را نمی‌شناسم")
                done(box.key(k), "تلویزیون هنوز اجازه‌ی این دکمه را نداده")
            }
            "POST /api/text" -> done(box.type(o.optString("text").take(500)), "اول روی تلویزیون برو روی جای نوشتن")
            "POST /api/open" -> unless(box.openApp(o.optString("pkg")))
            "POST /api/link" -> {
                val url = o.optString("url").trim()
                if (!Links.allowed(url)) error(400, "این لینک باز نمی‌شود") else unless(box.openLink(url))
            }
            "POST /api/message" -> {
                val text = o.optString("text").trim().take(300)
                if (text.isEmpty()) error(400, "پیام خالی است") else { box.message(me.name, text); ok() }
            }
            // anyone may bring the internet back; turning it off is the owner's
            "POST /api/vpn" -> {
                val on = o.optBoolean("on")
                if (!on && !me.owner) ownerOnly() else unless(box.vpn(on))
            }
            "POST /api/vpn/import" -> owner(me) { done(box.vpnImport(o.optString("text").trim()), "این لینک کانفیگ نیست") }
            "POST /api/vpn/bypass" -> owner(me) { box.vpnBypass(o.optString("pkg"), o.optBoolean("bypass")); ok() }
            "POST /api/tiles" -> owner(me) {
                val t = Tile.parseList(o.optJSONArray("tiles"))
                if (t == null) error(400, "حداکثر ${Tile.MAX} کاشی، هر کدام با نام") else { box.saveTiles(t); ok() }
            }
            "POST /api/setup" -> owner(me) { done(box.setup(o.optString("what")), "این صفحه روی این تلویزیون باز نشد") }
            "GET /api/devices" -> owner(me) {
                json(JSONObject().put("devices", JSONArray(pairing.devices().map { JSONObject().put("id", it.id).put("name", it.name).put("owner", it.owner).put("me", it.id == me.id) })))
            }
            "POST /api/devices/remove" -> owner(me) { done(pairing.remove(o.optString("id"), me), "این گوشی را نمی‌شود حذف کرد") }
            else -> error(404, "پیدا نشد")
        }
    }

    private inline fun owner(me: Pairing.Device, then: () -> Reply): Reply = if (me.owner) then() else ownerOnly()
    private fun ownerOnly() = error(403, "این کار با گوشی مدیر انجام می‌شود")
    private fun ok() = json(JSONObject().put("ok", true))
    private fun unless(inTheWay: String?) = if (inTheWay == null) ok() else error(409, inTheWay)
    private fun done(worked: Boolean, otherwise: String) = if (worked) ok() else error(409, otherwise)
    private fun json(o: JSONObject, status: Int = 200) = Reply(status, "application/json; charset=utf-8", o.toString().toByteArray())
    private fun error(status: Int, text: String) = json(JSONObject().put("error", text), status)
}
