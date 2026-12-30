package ir.kashi.tv

import fi.iki.elonen.NanoHTTPD
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.net.URL

class CatalogueTest {
    private val from = URL("https://a.ir/my/archive.json?key=1")
    private fun read(s: String) = Catalogue.read(s, from)
    private fun trouble(s: String): Words = try { read(s); throw AssertionError("taken: ${s.take(60)}") } catch (e: Catalogue.Trouble) { e.why }

    /** What docs/archive.md promises, by the file it shows. */
    @Test fun theOneInTheGuide() {
        val c = read(listOf("docs", "../docs", "../../docs").map { File(it, "archive.json") }.first { it.exists() }.readText())
        assertEquals(listOf("آرشیو خانه", 3, 0), listOf(c.name, c.items.size, c.skipped)); assertEquals(listOf("فیلم", "سریال", "کودک"), c.groups)
        val (film, series, kids) = c.items
        assertEquals("https://a.ir/my/films/baran.mp4", film.film!!.url); assertEquals("https://a.ir/my/posters/baran.jpg", film.poster); assertEquals(2001, film.year); assertEquals(film.id, film.film!!.id)
        assertEquals("https://a.ir/my/subs/baran.fa.srt" to "فارسی", film.film!!.subs.single().let { it.url to it.name })
        assertEquals(listOf("فصل ۱: مهمان، سفر", "فصل ۲: قسمت ۱، قسمت ۲"), series.seasons.map { s -> s.name + ": " + s.parts.joinToString("، ") { it.title } })
        assertEquals("خانه‌ی سبز · فصل ۲ · قسمت ۱", series.titleOf(series.parts[2]).fa); assertEquals("خانه‌ی سبز · Season 2 · Episode 1", series.titleOf(series.parts[2]).en)
        assertEquals("مدرسه‌ی موش‌ها · قسمت ۲", kids.titleOf(kids.parts[1]).fa); assertEquals(listOf("hls", "hls"), kids.parts.map { it.type }); assertEquals("", film.film!!.type); assertEquals("باران", film.titleOf(film.film!!).fa)
        assertEquals(series to series.parts[1], c.part(series.parts[1].id)); assertTrue(c.items.flatMap { i -> i.parts.map { it.id } + i.id }.all(Archive::has))
    }

    @Test fun addresses() {
        fun at(a: String) = Catalogue.address(from, a)
        assertEquals("https://a.ir/my/x.mp4", at("x.mp4")); assertEquals("https://a.ir/x.mp4?k=1&l=2", at("/x.mp4?k=1&l=2")); assertEquals("http://b.ir:8080/x", at("http://b.ir:8080/x")); assertEquals("https://b.ir/x", at("//b.ir/x"))
        assertEquals("https://a.ir/my/%D9%81%DB%8C%D9%84%D9%85%20%DB%B1.mp4", at("فیلم ۱.mp4")); assertEquals("https://a.ir/my/a%20b.mp4", at("a%20b.mp4"))
        for (bad in listOf("file:///data/x", "content://x/y", "javascript:alert(1)", "intent://x", "http://", "rtsp://a.ir/x", "https://a.ir/" + "x".repeat(3000))) assertNull(bad, at(bad))
    }

    @Test fun whatCannotBePlayedIsLeftOutAndCounted() {
        val c = read("""[{"title":"خوب","url":"a.mp4"}, {"title":"بی نشانی"}, {"url":"b.mp4"}, 5, null, {"title":"بد","url":"file:///x"}, {"title":"دوباره","url":"a.mp4"},
            {"title":"سریال","episodes":[{"url":"1.mp4"},{"title":"خالی"},{"url":"2.mp4"}]}, {"title":"بی قسمت","seasons":[{"episodes":[]}]}, {"title":null,"url":"c.mp4"}, {"title":2012,"url":"d.mp4","year":"2009","poster":null,"about":null}]""")
        assertEquals(listOf("خوب", "سریال", "2012"), c.items.map { it.title }); assertEquals(9, c.skipped); assertEquals("", c.name)
        // the third is still the third: the one between them has only no address
        assertEquals(listOf("قسمت ۱", "قسمت ۳"), c.items[1].parts.map { it.title }); assertEquals(listOf(2009, "", ""), c.items[2].run { listOf(year, poster, about) })
        for (none in listOf("[]", """{"items":[]}""", """{"items":[{"title":"x"}]}""")) assertTrue(none, "هیچ فیلمی" in trouble(none).fa)
        assertTrue("items" in trouble("""{"films":[]}""").fa); assertTrue("JSON" in trouble("films: a, b").en); assertTrue("JSON" in trouble("").en); trouble("[".repeat(200_000))
        assertEquals("the line that is wrong", "This file is not proper JSON. Look at line 3.", trouble("{\n\"items\": [\n{\"title\" \"x\"}\n]}").en)
    }

    @Test fun aNameOfItsOwnOutlivesAnAddress() {
        fun one(s: String) = read("[$s]").items.single()
        assertEquals(one("""{"id":7,"title":"x","url":"a.mp4?t=1"}""").id, one("""{"id":7,"title":"y","url":"b.mp4?t=2"}""").id)
        assertNotEquals(one("""{"title":"x","url":"a.mp4?t=1"}""").id, one("""{"title":"x","url":"a.mp4?t=2"}""").id)
        // every series counts its own from one
        val two = read("""[{"id":"s1","title":"x","episodes":[{"id":1,"url":"a"},{"id":2,"url":"b"}]},{"id":"s2","title":"y","episodes":[{"id":1,"url":"c"},{"id":2,"url":"d"}]}]""")
        assertEquals(0, two.skipped); assertEquals(4, two.items.flatMap { i -> i.parts.map { it.id } }.toSet().size)
    }

    @Test fun manyHaveAnEnd() {
        val c = read(JSONArray((1..3_100).map { JSONObject().put("title", "f$it").put("url", "$it.mp4") }).toString())
        assertEquals(Catalogue.MAX_ITEMS, c.items.size); assertEquals(100, c.skipped)
    }

    @Test fun findsWhateverKeyboardItWasWrittenOn() {
        val c = read("""[{"title":"خانه‌ی سبز","year":1996,"about":"خانواده‌ای در تهران","url":"a"},{"title":"کلاه‌قرمزی","group":"کودک","url":"b"},{"title":"The Green House","url":"c"}]""")
        fun titles(q: String, g: String = "") = c.find(q, g).map { it.title }
        assertEquals(listOf("خانه‌ی سبز"), titles("خانهي سبز")); assertEquals(listOf("کلاه‌قرمزی"), titles("كلاه")); assertEquals(listOf("The Green House"), titles("green")); assertEquals(listOf("خانه‌ی سبز"), titles("۱۹۹۶ تهران"))
        assertEquals(3, titles("").size); assertEquals(listOf("کلاه‌قرمزی"), titles("", "کودک")); assertEquals(emptyList<String>(), titles("سبز", "کودک")); assertEquals(emptyList<String>(), titles("0"))
    }

    @Test fun aFolderOfFilmsIsOneToo() {
        val c = Catalogue.read("""<html><h1>Index</h1><a href="../">../</a><a href="The.Matrix.1999.1080p.mkv">x</a><a href="Shahrzad.S01E02.mkv">x</a><a href="Shahrzad.S01E01.mkv">x</a>
            <a href="shahrzad.s02e01.mkv">x</a><a href="S01E05.mp4">x</a><a href="%D9%85%D8%A7%D8%AF%D8%B1.mp4">x</a><a href="note.txt">x</a></html>""", URL("https://a.ir/films/"))
        assertEquals(listOf("Shahrzad" to 3, "films" to 1, "The Matrix" to 1, "مادر" to 1), c.items.map { it.title to it.parts.size }); assertEquals(1999, c.items[2].year)
        assertEquals(listOf("فصل ۱، قسمت ۱", "فصل ۱، قسمت ۲", "فصل ۲، قسمت ۱"), c.items[0].run { seasons.flatMap { s -> s.parts.map { s.name + "، " + it.title } } }); assertEquals("https://a.ir/films/Shahrzad.S01E01.mkv", c.items[0].parts[0].url); assertEquals("https://a.ir/films/%D9%85%D8%A7%D8%AF%D8%B1.mp4", c.items[3].film!!.url)
        assertTrue("لینک" in try { Catalogue.read("<html>nothing</html>", from); "" } catch (e: Catalogue.Trouble) { e.why.fa })
    }
}

class ArchiveTest {
    @get:Rule val tmp = TemporaryFolder()
    private var now = 1_800_000_000_000L
    private var ticks = 0L
    private val kept = HashMap<String, String?>()
    private var said: () -> String = { TWO }
    private val asked = ArrayList<String>()
    private val web = Archive.Web { url, _, _ -> asked += url; Archive.Got(URL(url), said().toByteArray()) }
    private val here = HashMap<String, JSONObject>()
    private fun archive() = Archive(File(tmp.root, "archive.json"), File(tmp.root, "posters"), object : Archive.Kept {
        override fun get(name: String) = kept[name]
        override fun put(name: String, value: String?) { kept[name] = value }
    }, web, { now }, { ticks }, { here[it] }) { a, b -> a.length() > 3 && a.copyTo(b, overwrite = true).exists() }
    private fun Archive.list(from: Int = 0, q: String = "", group: String = "") = json(from, q, group)
    private fun until(what: () -> Boolean) { repeat(200) { if (what()) return; Thread.sleep(10) }; throw AssertionError("never") }

    @Test fun setReadAgainAndTakenAway() {
        val a = archive(); assertFalse(a.list().getBoolean("set")); assertNull(a.brief()); assertFalse(a.set); assertTrue(a.look().has("error")); a.due(); assertTrue(asked.isEmpty())
        val r = a.address(AT); assertEquals(listOf("خانه", 2, 1), listOf(r.getString("name"), r.getInt("items"), r.getInt("skipped"))); assertEquals(2, a.brief()!!.getInt("items"))
        val l = a.list(); assertEquals(listOf("a.ir", now, "", 2), listOf(l.getString("host"), l.getLong("at"), l.getString("said"), l.getInt("total")))
        // the key in it is nobody's to know
        for (o in listOf(l, a.brief()!!, a.json(l.getJSONArray("items").getJSONObject(0).getString("id"))!!)) assertFalse("$o", "secret" in "$o")
        // another one that is wrong leaves this one as it is
        said = { "no list" }; assertTrue(a.address("https://b.ir/x").has("error")); assertEquals("a.ir", a.list().getString("host")); assertEquals("", a.list().getString("said"))
        // and this one, when it is away for a while
        said = { throw IOException("$AT is away") }; assertTrue(a.look().getString("error").isNotEmpty()); assertEquals(2, a.list().getInt("total")); assertTrue(a.list().getString("said").let { it.isNotEmpty() && "secret" !in it })
        said = { TWO }; a.look(); assertEquals("", a.list().getString("said"))
        // after a power cut it is all there, with nobody asked for it
        asked.clear(); assertEquals(2, archive().list().getInt("total")); assertTrue(asked.isEmpty()); File(tmp.root, "archive.json").writeText("{\"url\":\"$AT\",\"te"); archive().list().let { assertTrue(it.getBoolean("set")); assertEquals(0, it.getInt("total")) }
        assertEquals(0, a.address("").getInt("items")); assertFalse(a.set); assertFalse(a.list().getBoolean("set")); assertFalse(File(tmp.root, "archive.json").exists()); assertFalse(archive().list().getBoolean("set"))
    }

    @Test fun readAgainNowAndThen() {
        val a = archive(); a.address(AT); asked.clear()
        a.due(); a.due(opened = true); ticks += 11 * 60_000; a.due(); Thread.sleep(50); assertTrue(asked.isEmpty())
        a.due(opened = true); until { asked.size == 1 }; Thread.sleep(50); a.due(opened = true); Thread.sleep(50); assertEquals(1, asked.size)
        ticks += 3 * 3_600_000; a.due(); until { asked.size == 2 }; Thread.sleep(50)
        // away: sooner again; and a box that has nothing yet asks each minute
        said = { throw IOException() }; ticks += 3 * 3_600_000; a.due(); until { asked.size == 3 }; Thread.sleep(50); ticks += 9 * 60_000; a.due(); Thread.sleep(50); assertEquals(3, asked.size); ticks += 2 * 60_000; a.due(); until { asked.size == 4 }; Thread.sleep(50)
        File(tmp.root, "archive.json").delete(); val b = archive(); b.due(); until { asked.size == 5 }; Thread.sleep(50); b.due(); Thread.sleep(50); assertEquals(5, asked.size); ticks += 61_000; b.due(); until { asked.size == 6 }
    }

    @Test fun goesOnWhereItWasLeft() {
        val a = archive(); a.address(AT); val c = a.shown.value!!.all!!; val (film, series) = c.items; val (e1, e2, e3) = series.parts
        assertTrue(a.next().isEmpty()); assertEquals("a series begins with its first", e1, a.plays(series.id)!!.second); assertEquals(film.film, a.plays(film.id)!!.second); assertNull(a.plays("a:none"))
        a.reached(film.id, 20_000, HOUR, false); assertTrue("who looked into it has not begun it", a.next().isEmpty())
        now += 1; a.reached(film.id, 600_000, HOUR, false); assertEquals(listOf(film.film), a.next().map { it.second }); assertEquals(600_000, a.at(film.id))
        now += 1; a.reached(e1.id, HOUR, HOUR, true); assertEquals("the next part, before the older film", listOf(e2, film.film), a.next().map { it.second }); assertEquals(0, a.at(e2.id)); assertEquals(e2, a.after(e1.id)!!.second)
        now += 1; a.reached(e2.id, 1_800_000, HOUR, false); assertEquals(e2, a.plays(series.id)!!.second)
        // seen once more for a moment it is seen all the same
        now += 1; a.reached(e1.id, 5_000, HOUR, false); assertTrue(a.far(e1.id)!!.third); assertEquals(e2, a.turn(series))
        val o = a.list().getJSONArray("next").getJSONObject(0); assertEquals(listOf(e2.id, series.id, "سریال", "فصل ۱، قسمت ۲", 1_800_000L, HOUR), listOf("id", "item", "title", "part").map { o.getString(it) } + listOf(o.getLong("at"), o.getLong("length")))
        assertEquals(0, a.list(q = "سریال").getJSONArray("next").length()); assertEquals(e2.id, a.json(series.id)!!.getString("next"))
        // it outlives a restart, and a list that is read anew
        assertEquals(listOf(e2.id, film.id), archive().let { b -> b.load(); b.next().map { it.second.id } })
        now += 1; a.reached(e2.id, HOUR, HOUR, true); now += 1; a.reached(e3.id, HOUR, HOUR, true); assertTrue(a.seen(series)); assertNull(a.turn(series)); assertNull(a.after(e3.id)); assertEquals(listOf(film.film), a.next().map { it.second })
        assertTrue(a.json(series.id)!!.getBoolean("seen")); assertEquals("and from the start again", e1, a.plays(series.id)!!.second)
        now += 91 * 86_400_000L; assertTrue("nobody goes on with it any more", a.next().isEmpty())
    }

    @Test fun whatIsKeptOnTheBox() {
        said = { """[{"title":"فیلم","url":"f.mp4"},{"title":"سریال","episodes":[{"url":"1.mp4"},{"url":"2.m3u8"}]}]""" }
        val a = archive(); a.address(AT); val (film, series) = a.shown.value!!.all!!.items; val (e1, e2) = series.parts
        fun parts() = a.json(series.id)!!.getJSONArray("seasons").getJSONObject(0).getJSONArray("parts").let { p -> (0 until p.length()).map(p::getJSONObject) }
        assertTrue(a.json(film.id)!!.run { getBoolean("keeps") && isNull("kept") }); assertEquals("a stream in pieces is no file", listOf(true, false), parts().map { it.getBoolean("keeps") }); assertFalse(a.json(series.id)!!.has("keeps"))
        here[e1.id] = JSONObject().put("film", "x").put("state", "ready"); here[film.id] = JSONObject().put("film", "y").put("state", "coming").put("got", 5)
        assertEquals("x", parts()[0].getJSONObject("kept").getString("film")); assertTrue(parts()[1].isNull("kept")); assertEquals(e2.id, parts()[1].getString("id")); assertEquals(5, a.json(film.id)!!.getJSONObject("kept").getInt("got"))
        // the list of all of them does not carry it
        assertFalse("kept" in a.list().toString())
    }

    @Test fun inPagesToItsEnd() {
        said = { JSONArray((1..130).map { JSONObject().put("title", "فیلم $it").put("url", "$it.mp4").put("group", if (it % 2 == 0) "زوج" else "فرد") }).toString() }
        val a = archive(); a.address(AT); fun ids(from: Int) = a.list(from).getJSONArray("items").let { l -> (0 until l.length()).map { l.getJSONObject(it).getString("id") } }
        assertEquals(listOf(60, 60, 10, 0), listOf(0, 60, 120, 180).map { ids(it).size }); assertEquals(130, listOf(0, 60, 120).flatMap(::ids).toSet().size); assertEquals(65, a.list(group = "زوج").getInt("total")); assertEquals(60, ids(-5).size)
        assertEquals("[\"فرد\",\"زوج\"]", a.list().getJSONArray("groups").toString())
    }

    @Test fun postersAndSubtitles() {
        val a = archive(); a.address(AT); val film = a.shown.value!!.all!!.items[0]; asked.clear()
        said = { "JPEG" }; assertEquals("JPEG", a.poster(film.id)!!.readText()); a.poster(film.id); assertEquals(listOf("https://a.ir/p.jpg"), asked); assertNull(a.poster("a:none"))
        File(tmp.root, "posters").deleteRecursively(); said = { throw IOException() }; assertNull(a.poster(film.id)); said = { "JPEG" }; assertNotNull("a line that broke is no answer", a.poster(film.id))
        File(tmp.root, "posters").deleteRecursively(); said = { throw Catalogue.Trouble(Archive.refusal(404)) }; assertNull(a.poster(film.id)); asked.clear(); assertNull(a.poster(film.id)); assertTrue("not asked for again today", asked.isEmpty())
        File(tmp.root, "posters").deleteRecursively(); said = { "x" }; assertNull("no picture", a.poster(film.id)); assertEquals(1, File(tmp.root, "posters").list()!!.size)
        val dir = File(tmp.root, "subs"); said = { if (asked.last().endsWith("2")) "WEBVTT\n\n00:01.000 --> 00:02.000\nسلام" else if (asked.last().endsWith("3")) "<html>gone</html>" else "1\n00:00:01,000 --> 00:00:02,000\nسلام" }
        assertEquals(listOf("فارسی.srt", "فارسی ۲.vtt"), a.subs(film.film!!, dir).map { it.name }); assertTrue(a.subs(a.shown.value!!.all!!.items[1].parts[0], dir).isEmpty()); assertFalse(dir.exists())
    }

    private companion object {
        const val AT = "https://a.ir/archive.json?key=secret"
        const val HOUR = 3_600_000L
        const val TWO = """{"name":"خانه","items":[{"title":"فیلم","url":"f.mp4","poster":"p.jpg","subs":[{"url":"s1","name":"فارسی"},{"url":"s2","name":"فارسی"},"s3"]},
            {"title":"سریال","seasons":[{"episodes":[{"url":"1.mp4"},{"url":"2.mp4"}]},{"episodes":[{"url":"3.mp4"}]}]},{"title":"بی نشانی"}]}"""
    }
}

/** What goes over the wire. */
class ArchiveWebTest {
    private class Site(val say: (String) -> NanoHTTPD.Response) : NanoHTTPD("127.0.0.1", 0) { override fun serve(s: NanoHTTPD.IHTTPSession): NanoHTTPD.Response = say(s.uri) }
    private fun trouble(what: () -> Unit): String = try { what(); "" } catch (e: Catalogue.Trouble) { e.why.en }

    @Test fun followsReadsAndRefuses() {
        fun ok(b: ByteArray) = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.OK, "text/plain", b.inputStream(), b.size.toLong())
        fun to(where: String) = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.REDIRECT, "text/plain", "").apply { addHeader("Location", where) }
        val site = Site { u -> when (u) {
            "/a" -> to("/b/list"); "/b/list" -> ok("here".toByteArray()); "/round" -> to("/round"); "/out" -> to("file:///etc/hosts"); "/large" -> ok(ByteArray(5_000))
            "/busy" -> NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", ""); "/key" -> NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.FORBIDDEN, "text/plain", "")
            else -> NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NOT_FOUND, "text/plain", "") } }
        site.start()
        try {
            fun get(p: String, most: Int = 1_000) = ArchiveWeb.get("http://127.0.0.1:${site.listeningPort}$p", most, System.nanoTime() + 5_000_000_000L)
            val r = get("/a"); assertEquals("here", String(r.body)); assertTrue("what is in it is meant from there", r.from.path == "/b/list")
            assertTrue("403" in trouble { get("/key") }); assertTrue("404" in trouble { get("/x") }); assertTrue("larger" in trouble { get("/large") }); assertEquals(5_000, get("/large", 5_000).body.size)
            for (p in listOf("/round", "/out", "/busy")) try { get(p); throw AssertionError(p) } catch (e: IOException) {}
        } finally { site.stop() }
    }
}
