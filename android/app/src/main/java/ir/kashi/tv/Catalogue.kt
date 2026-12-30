package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener
import java.net.URL
import java.net.URLDecoder

/**
 * What an archive has, read out of the file it gives (docs/archive.md), or out of a page with links to films. What in it cannot be
 * played or has no name is left out and counted: one bad line must not take the whole shelf away.
 */
class Catalogue(val name: String, val items: List<Item>, val skipped: Int) {
    class Sub(val url: String, val name: String)

    /** What plays: a film, or one part of a series. [n]: which one of its season, from 1. */
    class Part(val id: String, private val called: String, val n: Int, val url: String, val type: String, val subs: List<Sub>) {
        val title: String get() = called.ifEmpty { tx("قسمت ${Names.digits(n)}", "Episode ${Names.digits(n)}") }
    }

    class Season(private val called: String, val n: Int, val parts: List<Part>) {
        val name: String get() = called.ifEmpty { tx("فصل ${Names.digits(n)}", "Season ${Names.digits(n)}") }
    }

    /** [year]: 0 where it is not known. [film]: null for a series. */
    class Item(val id: String, val title: String, val year: Int, val about: String, val group: String, val poster: String, val film: Part?, val seasons: List<Season>) {
        val parts: List<Part> = film?.let(::listOf) ?: seasons.flatMap { it.parts }
        /** What it is looked for by. */
        internal val words by lazy { Folded.of("$title ${if (year > 0) "$year" else ""} $group $about") }

        /** What is on when this [part] plays. */
        fun titleOf(part: Part): Words = Names.both {
            if (film != null) title
            else listOfNotNull(title, seasons.takeIf { it.size > 1 }?.first { part in it.parts }?.name, part.title).joinToString(" · ")
        }
    }

    val groups: List<String> = items.map { it.group }.filter { it.isNotEmpty() }.distinct().take(MAX_GROUPS)
    private val byPart = HashMap<String, Pair<Item, Part>>().also { m -> for (i in items) for (p in i.parts) m[p.id] = i to p }
    private val byId = items.associateBy { it.id }
    fun item(id: String): Item? = byId[id]
    fun part(id: String): Pair<Item, Part>? = byPart[id]

    /** Every word of [q] is in it somewhere, whichever keyboard it was written on. */
    fun find(q: String, group: String): List<Item> {
        val all = Folded.of(q).split(' ').filter { it.isNotEmpty() }
        return items.filter { i -> (group.isEmpty() || i.group == group) && all.all { it in i.words } }
    }

    /** Why it could not be read; for whoever asks now, or later. */
    class Trouble(val why: Words) : Exception(why.en)

    companion object {
        const val MARK = "a:"
        const val MAX_ITEMS = 3_000
        const val MAX_PARTS = 20_000
        private const val MAX_GROUPS = 30
        private const val MAX_SUBS = 4

        private val EMPTY = Words("در این فایل هیچ فیلمی با اسم و نشانی نبود.", "There was no film with a name and an address in this file.")
        private val NO_FILMS = Words("در این صفحه لینک فیلمی نبود. نشانی خود فایل فهرست را بده.", "There was no link to a film on this page. Give the address of the list itself.")

        /** [from]: where it really came from; the addresses in it may be meant from there. */
        fun read(text: String, from: URL): Catalogue {
            val t = text.trimStart('\uFEFF').trim()
            return if (t.startsWith("{") || t.startsWith("[")) Reader(from).json(t) else if (t.startsWith("<")) page(t, from)
            else throw Trouble(Words("این نشانی فهرست فیلم نیست. باید JSON باشد.", "This address is no list of films. It has to be JSON."))
        }

        /** The same one has the same name for as long as its file calls it the same. */
        private fun id(of: String) = MARK + Pairing.sha256(of).take(20)

        /** Whole and as the net takes it, whatever letters it was written in. Null: it is none, or leads to no site. */
        fun address(from: URL, a: String): String? {
            val u = try { URL(from, a.trim()) } catch (e: Exception) { return null }
            if (u.protocol != "http" && u.protocol != "https" || u.host.isNullOrEmpty()) return null
            val path = StringBuilder()
            for (b in u.file.toByteArray()) { val c = b.toInt() and 0xff; if (c in 0x21..0x7e && c != '"'.code && c != '<'.code && c != '>'.code) path.append(c.toChar()) else path.append("%%%02X".format(c)) }
            return "${u.protocol}://${u.host}${if (u.port > 0) ":${u.port}" else ""}$path".takeIf(Links::allowed)
        }

        // ---- a page with links, as a server shows a folder

        private fun page(html: String, from: URL): Catalogue {
            val links = Fetch.links(html, from, MAX_PARTS).mapNotNull { (url, name) -> address(from, url)?.let { it to name } }
            if (links.isEmpty()) throw Trouble(NO_FILMS)
            val here = runCatching { URLDecoder.decode(from.path.trimEnd('/').substringAfterLast('/').replace("+", "%2B"), "UTF-8") }.getOrDefault("").ifEmpty { from.host }
            val films = ArrayList<Item>(); val shows = LinkedHashMap<String, MutableList<Triple<Int, Int, String>>>(); val names = HashMap<String, String>()
            for ((url, name) in links) {
                val e = Names.episode(name)
                if (e == null) {
                    if (films.size >= MAX_ITEMS) continue
                    val title = Names.title(name); val year = Regex(" \\((\\d{4})\\)$").find(title); val id = id("u:$url")
                    films += Item(id, title.removeSuffix(year?.value ?: ""), year?.groupValues?.get(1)?.toInt() ?: 0, "", "", "", Part(id, "", 1, url, typeOf(url, ""), emptyList()), emptyList())
                } else e.first.ifEmpty { here }.let { show -> names.putIfAbsent(show.lowercase(), show); shows.getOrPut(show.lowercase()) { ArrayList() } += Triple(e.second, e.third, url) }
            }
            val series = shows.map { (show, all) ->
                val seen = HashSet<String>()
                Item(id("s:$show"), names.getValue(show), 0, "", "", "", null, all.filter { seen.add(it.third) }.groupBy { it.first }.toSortedMap().map { (s, of) ->
                    Season("", s, of.sortedBy { it.second }.map { Part(id("u:${it.third}"), "", it.second, it.third, typeOf(it.third, ""), emptyList()) }) })
            }
            return Catalogue("", (series + films).take(MAX_ITEMS), 0)
        }

        private fun typeOf(url: String, said: String): String = when {
            said.equals("hls", ignoreCase = true) || url.substringBefore('?').endsWith(".m3u8", ignoreCase = true) -> HLS
            else -> ""
        }
        const val HLS = "hls"
    }

    // ---- JSON

    private class Reader(private val from: URL) {
        private var skipped = 0
        private var parts = 0
        private val taken = HashSet<String>()

        fun json(text: String): Catalogue {
            val all = try { JSONTokener(text).nextValue() } catch (e: JSONException) { throw Trouble(where(e, text)) } catch (e: StackOverflowError) { throw Trouble(where(JSONException(""), text)) }
            val o = all as? JSONObject
            val list = all as? JSONArray ?: o?.optJSONArray("items") ?: throw Trouble(Words("در این فایل «items» نیست.", "There is no “items” in this file."))
            val items = ArrayList<Item>()
            for (i in 0 until list.length()) {
                if (items.size >= MAX_ITEMS || parts >= MAX_PARTS) { skipped += list.length() - i; break }
                item(list.optJSONObject(i))?.let(items::add) ?: skipped++
            }
            if (items.isEmpty()) throw Trouble(EMPTY)
            return Catalogue(o?.said("name", 60).orEmpty(), items, skipped)
        }

        /** Where the file breaks off being JSON: whoever writes it is helped by the line. */
        private fun where(e: JSONException, text: String): Words {
            val at = Regex("at (?:character )?(\\d+)(?: of| \\[)").find(e.message.orEmpty())?.groupValues?.get(1)?.toIntOrNull() ?: return Words("این فایل JSON درستی نیست.", "This file is not proper JSON.")
            val line = text.take(at).count { it == '\n' } + 1
            return Names.both { tx("این فایل JSON درستی نیست. خط ${Names.digits(line)} را نگاه کن.", "This file is not proper JSON. Look at line ${Names.digits(line)}.") }
        }

        /** A text, or a number written as one. JSON's null is none. */
        private fun JSONObject.said(key: String, most: Int): String = when (val v = opt(key)) { is String -> v; is Number -> v.toString().removeSuffix(".0"); else -> "" }.trim().take(most)
        private fun JSONObject.address(key: String): String? = said(key, 4_096).ifEmpty { null }?.let { address(from, it) }

        private fun item(o: JSONObject?): Item? {
            val title = o?.said("title", 200)?.ifEmpty { null } ?: return null
            val own = o.said("id", 200)
            val seasons = o.optJSONArray("seasons") ?: o.optJSONArray("episodes")?.let { JSONArray().put(JSONObject().put("episodes", it)) }
            fun make(id: String, film: Part?, of: List<Season>) = Item(id, title, o.said("year", 4).toIntOrNull()?.takeIf { it in 1800..2200 || it in 1200..1500 } ?: 0, o.said("about", 2_000), o.said("group", 40), o.address("poster").orEmpty(), film, of)
            if (seasons == null) {
                val url = o.address("url") ?: return null
                val id = id(if (own.isNotEmpty()) "i:$own" else "u:$url")
                if (!taken.add(id)) return null
                parts++
                return make(id, part(o, id, "", 1, url), emptyList())
            }
            val id = id(if (own.isNotEmpty()) "i:$own" else "s:$title")
            if (id in taken) return null
            val read = (0 until seasons.length()).mapNotNull { s ->
                val season = seasons.optJSONObject(s); val all = season?.optJSONArray("episodes") ?: return@mapNotNull null
                val of = (0 until all.length()).mapNotNull { n -> all.optJSONObject(n).let { e -> episode(e, own.ifEmpty { title }, n + 1) }.also { if (it == null) skipped++ } }
                if (of.isEmpty()) null else Season(season.said("name", 60), s + 1, of)
            }
            if (read.isEmpty()) return null
            taken += id
            return make(id, null, read)
        }

        /** Its own name counts within its series alone: 1, 2 and 3 there are in each of them. */
        private fun episode(o: JSONObject?, of: String, n: Int): Part? {
            val url = o?.address("url") ?: return null
            if (parts >= MAX_PARTS) return null
            val own = o.said("id", 200); val id = id(if (own.isNotEmpty()) "p:$of/$own" else "u:$url")
            if (!taken.add(id)) return null
            parts++
            return part(o, id, o.said("title", 200), n, url)
        }

        private fun part(o: JSONObject, id: String, title: String, n: Int, url: String) = Part(id, title, n, url, typeOf(url, o.said("type", 10)), subs(o.optJSONArray("subs")))

        private fun subs(a: JSONArray?): List<Sub> = (0 until (a?.length() ?: 0)).mapNotNull { i ->
            val o = a!!.optJSONObject(i) ?: JSONObject().put("url", a.opt(i) as? String ?: "")
            o.address("url")?.let { Sub(it, o.said("name", 40)) }
        }.take(MAX_SUBS)
    }
}

/** Letters that look alike are the same ones: an Arabic keyboard has another ي and ك than a Persian one, and other digits. */
internal object Folded {
    fun of(s: String): String {
        val out = StringBuilder(s.length)
        for (c in s.lowercase()) when (c) {
            'ي', 'ى' -> out.append('ی')                          // fa
            'ك' -> out.append('ک')                               // fa
            'ة' -> out.append('ه')                               // fa
            'أ', 'إ', 'آ', 'ٱ' -> out.append('ا')                // fa
            '\u200c', '\u200d', '\u0640', in '\u064b'..'\u0652' -> {}  // fa
            in '۰'..'۹' -> out.append('0' + (c - '۰'))           // fa
            in '٠'..'٩' -> out.append('0' + (c - '٠'))           // fa
            else -> out.append(c)
        }
        return out.toString().replace(Regex("\\s+"), " ").trim()
    }
}
