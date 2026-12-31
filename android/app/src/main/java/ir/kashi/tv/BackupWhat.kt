package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Base64

/**
 * What is in a backup. The box's files of preferences go along whole and with their types, so what the next version keeps is in
 * it without a word here: named is only what stays. Behind the lock (BackupFile) stands
 *
 *     size (4) | JSON: {version, at, model, prefs: {file: {key: [type, value]}}, apps: [[pkg, name]], files: [[name, size]]} | the files
 */
object BackupWhat {
    /** The JSON, once it is opened. */
    const val WHAT = "what.json"
    /** What the phones know the box by (link/), and the viewer's own list of channels: kashi-live keeps it in its noBackupFilesDir. */
    const val PEM = "link.pem"
    const val PLAYLIST = "playlist-v1.db"
    const val PHOTOS = "photos/"
    private val FILES = mapOf(PEM to 65_536L, PLAYLIST to (64L shl 20))
    const val MAX_PHOTO = 24L shl 20
    private const val MAX_FILES = 5_000
    private const val MAX_WHAT = 16 shl 20

    /** Where kashi-live has the packs of channels that the viewer chose, beside what it noted of its last look for new ones, and which of its own files the channels are in. */
    private const val PACKS = "satellite-list-v1"

    /** Of this one box or moment: its Wi-Fi, what was measured or looked for, what is downloaded or being recorded. */
    private val STAYS = setOf("wifi", "care", "irnf-service", "irnf-diag", "source_health", "probe", "guide-check", "stream-check", "static-v1", "record_index", "online-list", "live-hd")
    private val STAY = mapOf(
        "kashi" to Regex("clock|start|inFront|lookedForNew|updateLater|vpnBack|films|had|backupAt|wasOn"),
        "irnetfree" to Regex("update(CheckedAt|Latest|Url|Dismissed)|notifAsked|batteryCardDismissed"),
        "recorder" to Regex("folder"),
        PACKS to Regex("etag|checked|attempt|next|generation"),
        "supplemental-guides" to Regex("due\\d+"))
    fun stays(file: String, key: String = ""): Boolean = file in STAYS || STAY[file]?.matches(key) == true

    /**
     * What is no text in the files known here. One that came as something else would bring Kashi down at each start. A key that is
     * new in a file goes in here unless it is a text; BackupTest finds it.
     */
    private val TEXTS = emptyMap<String, Char>()
    private val KINDS = mapOf(
        "kashi" to mapOf("theme|restAfter|letters" to 'i', "vpnWanted|autoUpdate|filmsTile|liveTile|filmAppTile|again|goesOn" to 'b'),
        "youtube" to TEXTS, "archive" to TEXTS, "film" to TEXTS,
        "irnetfree" to mapOf("everConnected|sortByPing|modulesMigrated" to 'b'),
        "appearance" to mapOf("dark|hideIp" to 'b'),
        "library" to mapOf("auto|logos|remember" to 'b', "folder:.*" to 'i'),
        "caption-style" to mapOf(".*" to 'i'),
        "playlist" to mapOf("alternatives" to 'b', "approved" to 'S'),
        "recorder" to mapOf("budget" to 'l', "clean" to 'b'),
        "supplemental-guides" to TEXTS, "preferred_sources" to TEXTS, "reminders" to TEXTS, "video" to TEXTS,
        "sports" to mapOf("teams" to 'S'), "kashi-live-ui" to TEXTS, "live_record_defaults" to mapOf("minutes" to 'i'),
        PACKS to mapOf("packs" to 'S'),
        "tracks-v1" to mapOf("autoFa" to 'b', "offset" to 'i')
    ).mapValues { (_, k) -> k.map { (key, kind) -> Regex(key) to kind } }
    /** Null: the file is not known here, and what is in it neither. */
    fun kind(file: String, key: String): Char? = KINDS[file]?.let { k -> k.firstOrNull { it.first.matches(key) }?.second ?: 's' }

    private val NAME = Regex("[A-Za-z0-9_][\\w.-]{0,79}")
    private val VERSION = Regex("\\d{1,4}\\.\\d{1,3}\\.\\d{1,3}(-[\\w.-]{1,40})?")

    private fun broken(): Nothing = throw BackupFile.Trouble(BackupFile.BROKEN)

    // ---- the settings

    private fun pack(v: Any?): JSONArray? = when (v) {
        is String -> "s" to v
        is Boolean -> "b" to "$v"
        is Int -> "i" to "$v"
        is Long -> "l" to "$v"
        is Float -> "f" to "$v"
        is Set<*> -> "S" to JSONArray(v.map { it.toString() })
        else -> null
    }?.let { (kind, value) -> JSONArray().put(kind).put(value) }

    private fun unpack(v: Any?): Any {
        val a = v as? JSONArray ?: broken()
        val s = a.opt(1)
        return when (a.opt(0)) {
            "s" -> s as? String
            "b" -> (s as? String)?.toBooleanStrictOrNull()
            "i" -> (s as? String)?.toIntOrNull()
            "l" -> (s as? String)?.toLongOrNull()
            "f" -> (s as? String)?.toFloatOrNull()
            "S" -> (s as? JSONArray)?.let { l -> (0 until l.length()).map { l.opt(it) as? String ?: broken() }.toSet() }
            else -> null
        } ?: broken()
    }

    /** By file and key; what stays is in none of them, whoever wrote it there. */
    fun prefs(what: JSONObject): Map<String, Map<String, Any>> {
        val all = what.opt("prefs") as? JSONObject ?: broken()
        return all.keys().asSequence().toList().filterNot { stays(it) }.associateWith { file ->
            if (!NAME.matches(file)) broken()
            val o = all.opt(file) as? JSONObject ?: broken()
            o.keys().asSequence().toList().filterNot { stays(file, it) }.associateWith { key ->
                val a = o.opt(key); val kind = kind(file, key)
                if (kind != null && (a as? JSONArray)?.opt(0) != "$kind") broken()
                unpack(a)
            }
        }
    }

    /** What a file is to hold on the box a backup comes to: the backup's, and of its own only what never goes along. */
    fun placed(file: String, mine: Map<String, *>, theirs: Map<String, Any>?): Map<String, Any?> {
        val stay = mine.filterKeys { stays(file, it) } + theirs.orEmpty()
        // other packs than this box has are not fetched while its last look is thought good for: the same two that kashi-live forgets when they are chosen
        return if (file == PACKS && mine["packs"] != theirs?.get("packs")) stay - "etag" - "next" else stay
    }

    // ---- all of it

    /** [files]: by the names they have in here. */
    fun of(version: String, at: Long, model: String, prefs: Map<String, Map<String, *>>, apps: List<Pair<String, String>>, files: Map<String, File>): JSONObject {
        val all = JSONObject()
        for ((file, m) in prefs) if (!stays(file)) all.put(file, JSONObject().also { o -> for ((k, v) in m) if (!stays(file, k)) pack(v)?.let { o.put(k, it) } })
        return JSONObject().put("version", version).put("at", at).put("model", model).put("prefs", all)
            .put("apps", JSONArray(apps.map { (pkg, name) -> JSONArray().put(pkg).put(name) }))
            .put("files", JSONArray(files.map { (name, f) -> JSONArray().put(name).put(f.length()) }))
            // what could not be brought back is found while the box is still there, not when it is gone
            .also { prefs(it); listed(it) }
    }

    private fun listed(what: JSONObject): List<Pair<String, Long>> {
        val a = what.opt("files") as? JSONArray ?: broken()
        if (a.length() > MAX_FILES) broken()
        val all = (0 until a.length()).map { i ->
            val one = a.optJSONArray(i) ?: broken()
            val name = one.opt(0) as? String ?: broken(); val size = (one.opt(1) as? Number)?.toLong() ?: broken()
            val most = FILES[name] ?: MAX_PHOTO.takeIf { name.startsWith(PHOTOS) && Photos.NAME.matches(name.removePrefix(PHOTOS)) } ?: broken()
            if (size !in 1..most) broken()
            name to size
        }
        if (all.distinctBy { it.first }.size != all.size) broken()
        return all
    }

    /** [files]: as [what] was made of them. */
    fun write(to: OutputStream, what: JSONObject, files: Collection<File>) {
        val b = what.toString().toByteArray()
        if (b.size > MAX_WHAT) throw IOException("${b.size} bytes")
        to.write(ByteBuffer.allocate(4).putInt(b.size).array())
        to.write(b)
        for ((f, size) in files.zip(listed(what).map { it.second })) if (f.inputStream().use { it.copyTo(to, 65_536) } != size) throw IOException("changed meanwhile")
    }

    /** Puts all of it into [dir], a new one, as it was; [WHAT] is there last. [mine]: this Kashi's version. */
    fun read(from: InputStream, dir: File, mine: String): JSONObject {
        val size = ByteBuffer.wrap(bytes(from, 4)).int
        if (size !in 2..MAX_WHAT) broken()
        val what = try { JSONObject(String(bytes(from, size), Charsets.UTF_8)) } catch (e: JSONException) { broken() } catch (e: StackOverflowError) { broken() }
        val version = what.opt("version") as? String ?: broken()
        if (!VERSION.matches(version)) broken()
        if (Installer.isNewer(version, mine)) throw BackupFile.Trouble(BackupFile.NEWER)
        prefs(what)
        File(dir, PHOTOS).mkdirs()
        for ((name, n) in listed(what)) {
            val f = File(dir, name)
            f.outputStream().use { to ->
                var left = n; val b = ByteArray(65_536)
                while (left > 0) {
                    val k = from.read(b, 0, minOf(left, b.size.toLong()).toInt())
                    if (k < 0) broken()
                    to.write(b, 0, k); left -= k
                }
                to.fd.sync()                                    // a power cut must not leave the name of a file alone
            }
            if (name == PEM && print(f.readBytes()) == null || name.startsWith(PHOTOS) && f.inputStream().use { it.read() != 0xFF || it.read() != 0xD8 }) broken()
        }
        if (from.read() >= 0) broken()
        put(File(dir, WHAT), what)
        return what
    }

    private fun bytes(from: InputStream, n: Int): ByteArray {
        val b = ByteArray(n); var i = 0
        while (i < n) { val k = from.read(b, i, n - i); if (k < 0) broken(); i += k }
        return b
    }

    fun put(f: File, what: JSONObject) {
        val next = File(f.path + ".new")
        next.outputStream().use { it.write(what.toString().toByteArray()); it.fd.sync() }
        if (!next.renameTo(f)) throw IOException("not renamed")
    }

    // ---- what the phone is told

    /** The print of the certificate in [pem], as link/ says it; null: there is none, or no key to it. */
    fun print(pem: ByteArray): String? {
        val text = String(pem, Charsets.ISO_8859_1)
        val der = Regex("-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\\s]+)-----END CERTIFICATE-----").find(text)?.takeIf { "PRIVATE KEY-----" in text } ?: return null
        val b = runCatching { Base64.getMimeDecoder().decode(der.groupValues[1]) }.getOrNull()?.takeIf { it.isNotEmpty() } ?: return null
        return MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
    }

    /** As in docs/api.md. [here]: the apps of this box. */
    fun about(what: JSONObject, here: Set<String>): JSONObject {
        val all = prefs(what); val kashi = all["kashi"].orEmpty()
        fun n(v: Any?) = runCatching { JSONArray(v as String).length() }.getOrDefault(0)
        val apps = (what.opt("apps") as? JSONArray)?.let { a -> (0 until minOf(a.length(), 300)).mapNotNull { a.optJSONArray(it) }.map { it.optString(0) to it.optString(1).take(60) } }.orEmpty()
        val relay = kashi["relay"] as? String; val secret = kashi["secret"] as? String
        return JSONObject().put("at", what.optLong("at")).put("version", what.optString("version")).put("model", what.optString("model").take(60))
            .put("phones", JSONArray(Pairing(kashi["devices"] as? String, {}).devices().map { it.name }))
            .put("tiles", n(kashi["tiles"])).put("reminders", n(kashi["reminders"])).put("servers", n(all["irnetfree"]?.get("servers")))
            .put("photos", listed(what).count { it.first.startsWith(PHOTOS) })
            .put("away", if (relay == null || secret == null || !Away.allowed(relay)) "" else Away.address(relay, secret))
            .put("missing", JSONArray(apps.filter { it.first.isNotEmpty() && it.second.isNotBlank() && it.first !in here }.map { JSONObject().put("pkg", it.first).put("name", it.second) }))
    }

    /** The phone that asked for it stays in: it may not be one of those in the backup. */
    fun keep(what: JSONObject, by: Pairing.Device) {
        val kashi = what.getJSONObject("prefs").let { p -> p.optJSONObject("kashi") ?: JSONObject().also { p.put("kashi", it) } }
        Pairing(kashi.optJSONArray("devices")?.optString(1), { kashi.put("devices", pack(it)) }).keep(by)
    }
}
