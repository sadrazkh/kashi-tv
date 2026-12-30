package ir.kashi.live

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** The channels as the phones see them, from kashi-live's own files. All of it on one thread, as [Catalog] wants it. */
internal class Lists(private val app: Context) {
    private val state by lazy { app.getSharedPreferences(NEWER, 0) }
    private var opened: Pair<Catalog, Map<String, *>>? = null
    /** New channels of the day are a new file to kashi-live, and the one held here would be the old one for ever: another list than the TV's. */
    private val db: Catalog get() {
        val now = state.all
        opened?.let { (had, then) -> if (then == now) return had; opened = null; had.close() }
        return Catalog(app).also { it.prefer(first); opened = it to now }
    }
    /** The channels that stand first among equals in the search at hand. */
    private var first = emptyList<String>()
    private val firsts = LinkedHashMap<Pair<String, String>, List<String>>()

    /**
     * What was watched here lately comes first among equals in a search, as MainActivity.request has it: by what was so on the
     * first page, for the pages after it and for the channel chosen out of it. [fresh]: this is that page. To be said before [rows].
     */
    fun prefer(scope: String, words: String, recent: List<String>, fresh: Boolean): List<String> {
        val of = scope to words
        first = if (words.isBlank()) emptyList() else firsts[of].takeUnless { fresh } ?: SourceHealth(app).let { h -> recent.filter { !isMine(it) && h.recentSuccess(db.sources(it)) } }
        if (words.isNotBlank()) { firsts.remove(of); firsts[of] = first; if (firsts.size > 8) firsts.remove(firsts.keys.first()) }
        db.prefer(first)
        return first
    }
    private val playlist by lazy { Playlist(app) }
    private val guide by lazy { Guide(app) }

    /** What was on by the guide when [words] were looked for: kept, for the pages after it and for the channel chosen out of it. [what]: by the channel, the programme it was found for. */
    class Hits(val words: String, val scope: String, val all: List<Channel>, val what: Map<String, Programme>)
    private var hits: Hits? = null
    fun hits(scope: String, words: String): Hits? = hits?.takeIf { it.words == words && it.scope == scope }

    fun channel(id: String): Channel? = if (isMine(id)) playlist.channel(id) else db.channel(id)

    /**
     * In the order of MainActivity.rows, line by line: a channel is played by its place in the TV's list, and the next one
     * is that list's next. [ids]: the favourites or the last seen ones, for these two. [again]: with what was on before.
     */
    fun rows(scope: String, words: String, ids: List<String>?, from: Int, n: Int, again: Boolean = false): List<Channel> {
        // «ورزشی با کیفیت بالا», «خبری با پشتیبان»: of what the rest of it finds, those with a sharp picture, or with more than one source
        val safe = if (words.isBlank()) null else backupSearch(words)
        if (words.isNotBlank()) (safe ?: qualitySearch(words))?.let { rest ->
            val some = if (safe == null) SourceHealth(app).observedHd() + db.highDefinition() else several(keep = from > 0 || again)
            if (ids != null) return rows(scope, rest, ids.filter { it in some }, from, n)
            if (scope == MINE) return playlist.personal(some.filter { isMine(it) }, rest).drop(from).take(n)
            return generateSequence(0) { it + 64 }.map { db.search(rest, scope, 64, it) }.takeWhile { it.isNotEmpty() }.flatten().filter { it.id in some }.drop(from).take(n).toList()
        }
        // «شبکه ترکی با زیرنویس فارسی»: of the channels seen here, those that had it
        if (words.isNotBlank()) TrackQuery.parse(words)?.let { asked ->
            return asked.ids(app, ids).chunked(96).asSequence().flatMap { some ->
                val (mine, others) = some.partition { isMine(it) }
                val own = if (scope == MINE || ids != null) playlist.personal(mine, asked.rest) else emptyList()
                val found = (own + if (scope == MINE) emptyList() else db.personal(others, asked.rest, 96, 0).filter { ids != null || inScope(it, scope) }).associateBy { it.id }
                some.asSequence().mapNotNull(found::get)
            }.drop(from).take(n).toList()
        }
        // looked for in all of it: what is called so in the viewer's own list comes first, and the catalogue goes on where that ends
        if (ids == null && scope.isEmpty() && words.isNotBlank() && playlist.installed()) {
            val total = playlist.matchingCount(words)
            if (total > 0) {
                val own = if (from < total) playlist.search(words, n, from) else emptyList()
                return if (own.size >= n) own else own + db.search(words, scope, n - own.size, maxOf(0, from - total))
            }
        }
        if (ids == null && scope != MINE && words.isNotBlank()) {
            val asked = ProgrammeQuery.parse(words)
            // «پایتخت»: no channel is called that, so those that will show it
            val title = isTitle(asked, words)
            if (title) {
                val called = db.search(words, scope, n, from)
                // the end of a list of channels is not the beginning of one of programmes
                if (called.isNotEmpty() || from > 0 && db.search(words, scope, 1, 0).isNotEmpty()) return called
            }
            if (asked.liveOnly || asked.period != null || title) {
                val old = if (from == 0 && !again) null else hits(scope, words)
                val all = (old ?: onAir(words, asked, scope).also { hits = it }).all
                if (title || all.isNotEmpty() || asked.period != null || asked.category != null || asked.terms.isEmpty()) return all.drop(from).take(n)
            }
        }
        return when {
            scope == MINE -> playlist.search(words, n, from)
            ids == null -> db.search(words, scope, n, from)
            ids.none { isMine(it) } -> db.personal(ids, words, n, from)
            else -> ids.asSequence().chunked(96).flatMap { some ->
                val (mine, others) = some.partition { isMine(it) }
                val found = (db.personal(others, words, 96, 0) + playlist.personal(mine, words)).associateBy { it.id }
                some.asSequence().mapNotNull(found::get)
            }.drop(from).take(n).toList()
        }
    }

    private var more: Set<String>? = null
    /** Who has more than one source: many are looked up for it, so the pages after the first one [keep] it. */
    private fun several(keep: Boolean): Set<String> = more?.takeIf { keep } ?: Refresh(app).let { links ->
        db.multiple(links.changedIds() + playlist.alternativeIds()) { id -> playlist.alternatives(id, links.sources(id, db.sources(id))) }.toSet()
    }.also { more = it }

    private fun onAir(words: String, asked: ProgrammeQuery, scope: String): Hits {
        val what = LinkedHashMap<String, Programme>()
        for ((id, p) in guide.discover(asked, System.currentTimeMillis())) if (id !in what) what[id] = p
        return Hits(words, scope, what.keys.mapNotNull(db::channel).filter { c ->
            (asked.language == null || asked.language in c.langs.split(",")) && inScope(c, scope)
        }, what)
    }

    private fun inScope(c: Channel, scope: String) = when {
        scope.isEmpty() -> true
        scope.startsWith(COUNTRY) -> c.country.equals(scope.substringAfter(':'), true)
        else -> ChannelGroups.matches(scope, c)
    }

    /** Where the channel stands in that list. */
    fun place(id: String, scope: String, words: String, ids: List<String>?): Int? = find(id) { from, n -> rows(scope, words, ids, from, n, again = true) }

    fun groups(lang: String): JSONObject = JSONObject()
        .put("groups", JSONArray(GROUPS.map { (id, label) -> JSONObject().put("id", id).put("label", label.said(lang)) }))
        .put("countries", JSONArray(db.countries().map { outward(it) }.distinct().sorted()))

    /** A country as this catalogue writes it. */
    fun inward(scope: String): String = written(scope, db.countries())

    fun channels(scope: String, words: String, ids: List<String>?, from: Int, favourites: Set<String>, lang: String): JSONObject {
        val rows = rows(scope, words, ids, from, MANY + 1)
        val shown = rows.take(MANY)
        val keys = shown.associate { it.id to key(it.id) }
        val on = guide.nowNext(keys.values.filterNotNull())
        val what = if (ids == null) hits(scope, words)?.what.orEmpty() else emptyMap()
        return JSONObject().put("more", rows.size > MANY)
            .put("channels", JSONArray(shown.map { json(it, it.id in favourites, on[keys[it.id]].orEmpty(), found = what[it.id], lang = lang) }))
    }

    private var asked: Triple<String, Long, List<Programme>>? = null

    /** From the one on now. Kept for a minute: the phone asks every few seconds what is on. */
    fun programmes(id: String): List<Programme> {
        val now = System.currentTimeMillis()
        val had = asked?.takeIf { it.first == id && now - it.second in 0L until 60_000L }
        return (had ?: Triple(id, now, key(id)?.let { guide.schedule(it, now) }.orEmpty()).also { asked = it }).third.filter { it.end > now }
    }

    private fun key(id: String): String? = if (isMine(id)) playlist.guideId(id) else id

    companion object {
        const val MINE = "mine"
        const val COUNTRY = "country:"
        /** Where SatelliteList and Catalog note which file it is. */
        const val NEWER = "satellite-list-v1"
        /** ChannelGroups.availability and sourceFilters: who has a guide, more than one source, or worked today is looked up anew each time, and no place in them is one for long. What is new in the catalogue stands there too. The phones have none of them. */
        val ANEW = setOf("arrivals", "guide24", "sampled", "multiple", "played")
        /** Persian, Dari and Tajik together: in the same menu there, and yet a group like those below. */
        const val FAMILY = "persianFamily"
        /** To one page of the phone. */
        const val MANY = 30

        /** BrowseScreen's own filters: it has them for itself, and only while it is on the TV. InsideTest holds the two together. */
        val GROUPS = listOf(
            "" to Words("همهٔ شبکه‌ها", "All channels"), "favorites" to Words("علاقه‌مندی‌ها", "Favorites"), "mine" to Words("فهرست من", "My list"), "recent" to Words("تازه دیده‌اید", "Recently watched"),
            "fas" to Words("فارسی", "Persian"), "eng" to Words("انگلیسی", "English"), "tur" to Words("ترکی", "Turkish"), "aze" to Words("آذری", "Azerbaijani"),
            "documentary" to Words("مستند", "Documentary"), "football" to Words("فوتبال", "Football"),
            "iran_movies" to Words("فیلم ایرانی", "Iranian films"), "iran_series" to Words("سریال ایرانی", "Iranian series"),
            "ara" to Words("عربی", "Arabic"), "news" to Words("خبری", "News"), "sports" to Words("ورزشی", "Sports"), "movies" to Words("فیلم", "Movies"),
            "series" to Words("سریال", "Series"), "music" to Words("موسیقی", "Music"), "kids" to Words("کودک", "Kids"), "education" to Words("آموزشی", "Education"),
            "gem" to Words("شبکه‌های جم", "GEM TV"), "persiana" to Words("پرشیانا", "Persiana")
        )

        fun isMine(id: String) = id.startsWith("m3u:")

        /** Words with no time in them, long enough to be the name of a programme. */
        fun isTitle(asked: ProgrammeQuery, words: String) = !asked.liveOnly && asked.period == null && SearchKey.normalize(words).length >= 3 && asked.terms.isNotEmpty()

        /** The TV's search field takes so many letters and leaves out what is around them. */
        fun words(q: String) = q.trim().take(96).trim()

        /** The catalogue says UK for what the rest of the world, and a phone, knows as GB. */
        fun outward(country: String) = if (country == "UK") "GB" else country
        fun written(scope: String, countries: List<String>): String {
            if (!scope.startsWith(COUNTRY)) return scope
            val code = scope.substringAfter(':').uppercase()
            return COUNTRY + if (code == "GB" && "GB" !in countries) "UK" else code
        }

        fun find(id: String, rows: (from: Int, n: Int) -> List<Channel>): Int? {
            var from = 0
            while (true) {
                val some = rows(from, 240)
                val i = some.indexOfFirst { it.id == id }
                if (i >= 0) return from + i
                if (some.size < 240) return null
                from += 240
            }
        }

        /** As the TV calls it in that language (Channel.displayName). */
        fun named(c: Channel, lang: String) = if (lang == Words.EN) c.name.ifBlank { c.fa } else c.fa.ifBlank { c.name }

        fun json(p: Programme): JSONObject = JSONObject().put("title", p.title).put("start", p.start).put("end", p.end)

        fun json(c: Channel, favourite: Boolean, programmes: List<Programme>, now: Long = System.currentTimeMillis(), found: Programme? = null, lang: String = Words.FA): JSONObject = JSONObject()
            .put("id", c.id).put("name", named(c, lang)).put("country", outward(c.country)).put("fav", favourite)
            .put("now", programmes.firstOrNull { now in it.start until it.end }?.let { json(it) } ?: JSONObject.NULL)
            .put("next", programmes.firstOrNull { it.start > now }?.let { json(it) } ?: JSONObject.NULL)
            .put("found", found?.let { json(it) } ?: JSONObject.NULL)
    }
}
