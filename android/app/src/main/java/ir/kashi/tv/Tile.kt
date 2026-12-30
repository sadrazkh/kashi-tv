package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import java.net.InetAddress

/**
 * One tile of the TV's home: an installed app, a link, the family's photos, the films, or the one that asks to be called. [color] is an index into the tile palette.
 * [label] is what it is kept with, [shown] what it is called where somebody reads it.
 */
data class Tile(val kind: String, val label: String, val target: String, val color: Int) {
    fun toJson(): JSONObject = JSONObject().put("kind", kind).put("label", label).put("target", target).put("color", color)

    /** What Kashi named itself is said in both languages; what somebody called it stays. */
    val shown: String get() = named(kind, target)?.takeIf { it.fa == label }?.toString() ?: label

    /** The drawing it has on the TV and on the phones (web/remote/symbol-N.png, and symbol() in app.js); 6: the app's own icon instead. */
    val symbol: Int get() = when {
        kind == PHOTOS -> 3
        kind == FILMS -> 7
        kind == LINK -> 5
        kind == CALL -> 9
        Regex("youtube|smarttube|teamsmart", RegexOption.IGNORE_CASE).containsMatchIn(target) -> 0
        "filimo" in target.lowercase() -> 1
        "telewebion" in target.lowercase() -> 2
        target == LiveWay.PKG -> 8
        else -> 6
    }

    companion object {
        const val APP = "app"
        const val LINK = "link"
        const val PHOTOS = "photos"
        const val FILMS = "films"
        /** «به من زنگ بزن». */
        const val CALL = "call"
        const val COLORS = 6
        /** With the phone's own tile that is two rows of three: what fits at a size read from the sofa. */
        const val MAX = 5

        private val FILMS_NAME = Words("فیلم‌ها", "Films")
        private val ARCHIVE_NAME = Words("آرشیو من", "My archive")
        private val PHOTOS_NAME = Words("عکس‌ها", "Photos")
        private val CALL_NAME = Words("به من زنگ بزن", "Call me")
        private val LIVE_NAME = Words("کاشی لایو", "Kashi Live")
        private val FILM_NAME = Words("کاشی فیلم", "Kashi Film")
        private fun named(kind: String, target: String): Words? = when {
            kind == FILMS -> if (target == Archive.PLACE) ARCHIVE_NAME else FILMS_NAME
            kind == PHOTOS -> PHOTOS_NAME
            kind == CALL -> CALL_NAME
            kind == APP && target == LiveWay.PKG -> LIVE_NAME
            kind == APP && target == FilmApp.PKG -> FILM_NAME
            else -> null
        }

        /** An app as the TV and the phones list it; a part of Kashi by the name it has in their language. */
        fun appName(pkg: String, label: String): String = named(APP, pkg)?.toString() ?: label

        fun listJson(tiles: List<Tile>): JSONArray = JSONArray(tiles.map { it.toJson() })

        /** Null when any tile is not one: a home half saved is worse than one not saved. */
        fun parseList(a: JSONArray?): List<Tile>? {
            if (a == null || a.length() > MAX) return null
            return (0 until a.length()).map { i ->
                val o = a.optJSONObject(i) ?: return null
                val t = Tile(o.optString("kind"), o.optString("label").trim().take(24), o.optString("target").trim(), Math.floorMod(o.optInt("color"), COLORS))
                if (t.label.isEmpty() || t.target.isEmpty()) return null
                if (t.kind == LINK && !Links.allowed(t.target)) return null
                if (t.kind !in listOf(LINK, APP, PHOTOS, FILMS, CALL)) return null
                // a phone in English sends back the name it was given: nobody renamed the tile
                named(t.kind, t.target)?.takeIf { it.en == t.label }?.let { t.copy(label = it.fa) } ?: t
            }
        }

        val filmsTile = Tile(FILMS, FILMS_NAME.fa, FILMS, 1)
        val liveTile = Tile(APP, LIVE_NAME.fa, LiveWay.PKG, 2)
        val filmAppTile = Tile(APP, FILM_NAME.fa, FilmApp.PKG, 3)

        /** Without those whose app was taken off the box. [apps]: null while they are not known yet. */
        fun there(tiles: List<Tile>, apps: List<Pair<String, String>>?): List<Tile> =
            if (apps == null) tiles else tiles.filter { t -> t.kind != APP || apps.any { it.first == t.target } }

        /** The first home, from what is installed: known by the names people see, since package names differ between builds. */
        private val KNOWN = listOf("youtube", "یوتیوب", "smarttube", "filimo", "فیلیمو", "namava", "نماوا", "telewebion", "تلوبیون", "filmnet", "فیلم‌نت")      // fa

        fun firstHome(apps: List<Pair<String, String>>): List<Tile> =
            KNOWN.flatMap { k -> apps.filter { (_, label) -> label.contains(k, ignoreCase = true) } }
                .distinct().take(MAX - 2).map { (pkg, label) -> Tile(APP, label.take(24), pkg, 0) }
                .plus(liveTile).plus(filmsTile).mapIndexed { i, t -> t.copy(color = i % COLORS) }
    }
}

object Links {
    /** Web links only: a link from a phone must not reach another app's private screens (intent:, file:, content:). */
    fun allowed(url: String): Boolean = url.length <= 2048 && Regex("^https?://[^\\s/]+\\S*$", RegexOption.IGNORE_CASE).matches(url)

    /** What is installed must not be changed on its way: from the internet only locked, and as it is from a computer at home. */
    fun safe(url: String): Boolean = allowed(url) && (url.startsWith("https://", true) ||
        Regex("^http://((\\d{1,3}\\.){3}\\d{1,3})(:\\d+)?(/\\S*)?$", RegexOption.IGNORE_CASE).matchEntire(url)?.let { m -> runCatching { InetAddress.getByName(m.groupValues[1]).run { isSiteLocalAddress || isLoopbackAddress } }.getOrDefault(false) } == true)

    fun isYoutube(url: String): Boolean =
        Regex("^https?://((www|m|music)\\.)?(youtube\\.com|youtu\\.be)(/|$)\\S*", RegexOption.IGNORE_CASE).matches(url)
}
