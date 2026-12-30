package ir.kashi.tv

import fi.iki.elonen.NanoHTTPD
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File
import java.net.Proxy
import java.net.URL
import java.nio.charset.Charset

class NamesTest {
    @Test fun titles() {
        for ((name, title) in mapOf(
            "The.Matrix.1999.1080p.BluRay.x264-YIFY.mkv" to "The Matrix (1999)",
            "Blade.Runner.2049.2017.720p.mkv" to "Blade Runner 2049 (2017)",
            "1917.2019.WEB-DL.mkv" to "1917 (2019)",
            "Breaking.Bad.S01E02.720p.HDTV.mkv" to "Breaking Bad · فصل ۱ قسمت ۲",
            "Shahrzad 2015 S03E11.mp4" to "Shahrzad · فصل ۳ قسمت ۱۱",
            "[Film2Media] Inception (2010) 1080p.mkv" to "Inception (2010)",
            "www.site.com - Coco.2017.mkv" to "Coco (2017)",
            "مادر_علی_حاتمی.mp4" to "مادر علی حاتمی",
            "Charlottes.Web.2006.mkv" to "Charlottes Web (2006)",
            "1080p.mkv" to "1080p",
            "2012.mkv" to "2012",
            "Call.Me.By.Your.Name.2017.mkv" to "Call Me By Your Name (2017)",
            "VID_20261225.mp4" to "VID 20261225")) assertEquals(name, title, Names.title(name))
    }

    @Test fun kindsAndSizes() {
        assertEquals(Names.VIDEO, Names.kind("a.MKV")); assertEquals(Names.SUB, Names.kind("a.srt")); assertEquals(Names.OTHER, Names.kind("mkv")); assertEquals(Names.OTHER, Names.kind("a.zip"))
        assertEquals("۲٫۱ گیگ", Names.size(2_100_000_000)); assertEquals("۲ گیگ", Names.size(2_000_000_000)); assertEquals("۷۰۰ مگ", Names.size(700_000_000)); assertEquals("۱ مگ", Names.size(1_000_000)); assertEquals("۶۷۸ کیلوبایت", Names.size(677_571)); assertEquals("۱ کیلوبایت", Names.size(2)); assertEquals("۰ مگ", Names.size(-5))
        assertEquals("۱:۰۲:۰۳", Names.time(3_723_000)); assertEquals("۲:۰۳", Names.time(123_999))
        assertEquals(listOf("e1", "e2", "e10"), listOf("e10", "e2", "e1").sortedWith(Names.ORDER))
    }

    @Test fun theSameInEnglish() = Tongue.speaking(Tongue.EN) {
        assertEquals("Breaking Bad · Season 1 Episode 2", Names.title("Breaking.Bad.S01E02.720p.HDTV.mkv")); assertEquals("Season 3 Episode 11", Names.title("S03E11.mp4")); assertEquals("The Matrix (1999)", Names.title("The.Matrix.1999.1080p.BluRay.x264-YIFY.mkv"))
        assertEquals(listOf("2.1 GB", "2 GB", "700 MB", "1 MB", "678 KB", "1 KB", "0 MB"), listOf<Long>(2_100_000_000, 2_000_000_000, 700_000_000, 1_000_000, 677_571, 2, -5).map { Names.size(it) })
        assertEquals("1:02:03", Names.time(3_723_000)); assertEquals("2:03", Names.time(123_999)); assertEquals("1234", Names.digits(1234))
        // kept, it is there in both, whoever's turn it is
        val kept = Names.both { Names.title("Shahrzad S01E02.mkv") + ", " + Names.size(700_000_000) }
        assertEquals("Shahrzad · فصل ۱ قسمت ۲, ۷۰۰ مگ", kept.fa); assertEquals("Shahrzad · Season 1 Episode 2, 700 MB", kept.toString())
    }

    @Test fun namesAFileCanHave() {
        assertEquals("a b.mkv", Names.safe("a/b.mkv")); assertEquals("passwd", Names.safe("../../passwd")); assertEquals("film", Names.safe("..")); assertEquals("x.mkv", Names.safe("x.mkv. "))
        val long = Names.safe("ف".repeat(300) + ".mkv")
        assertTrue(long.toByteArray().size <= 200); assertTrue(long.endsWith(".mkv"))
    }

    @Test fun subtitlesOfWindows() {
        val said = "سلام، چطوری؟"
        assertEquals(said, Names.words(said.toByteArray()))
        // it has no Persian ye, only the Arabic one
        val old = "سلام، چطوري؟"
        assertEquals(old, Names.words(old.toByteArray(Charset.forName("windows-1256"))))
        assertEquals(said, Names.words(byteArrayOf(-1, -2) + said.toByteArray(Charsets.UTF_16LE)))
        assertEquals(said, Names.words(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + said.toByteArray()))
    }
}

class FolderTest {
    @get:Rule val tmp = TemporaryFolder()
    private fun put(path: String) = File(tmp.root, "flash/$path").apply { parentFile!!.mkdirs(); writeText("x") }
    private val root get() = File(tmp.root, "flash")

    @Test fun whatAPersonWantsToSee() {
        for (p in listOf("Series/e10.mkv", "Series/e2.mkv", "Coco (2017)/Coco.2017.mkv", "Coco (2017)/note.txt", "Coco (2017)/Coco.2017.fa.srt", "Android/data/x.mp4", ".trash/a.mkv", "LOST.DIR/1", "b.mp3", "a.jpg", "old.avi")) put(p)
        val all = Folder.list(root, "")!!
        assertEquals(listOf("folder Series", "video Coco (2017)", "video old", "sound b", "picture a"), all.map { "${it.kind} ${it.title}" })
        assertEquals("Coco (2017)/Coco.2017.mkv", all[1].path)
        val series = Folder.list(root, "Series")!!
        assertEquals(listOf("Series/e2.mkv", "Series/e10.mkv"), series.map { it.path })
        assertEquals("e10.mkv", Folder.next(series[0].file)!!.name); assertNull(Folder.next(series[1].file))
        assertEquals(listOf("Coco.2017.fa.srt"), Folder.subs(all[1].file).map { it.name })
        put("Series/e2.srt"); put("Series/e10.srt")
        assertEquals(listOf("e2.srt"), Folder.subs(series[0].file).map { it.name })
    }

    @Test fun whatAndroidMadeIsSeenOnceSomethingIsInIt() {
        for (d in listOf("Alarms", "Podcasts", "Movies/.thumbnails", "Mine", "Series/Music")) File(root, d).mkdirs()
        put("DCIM/a.jpg")
        assertEquals(listOf("DCIM", "Mine", "Series"), Folder.list(root, "")!!.map { it.path })
        assertEquals("further in, a folder is what somebody made", listOf("Series/Music"), Folder.list(root, "Series")!!.map { it.path })
    }

    /** The next part of a series comes by itself, the next film of a folder does not. */
    @Test fun whatGoesOnByItself() {
        fun on(a: String, b: String) = Folder.goesOn(File(a), File(b))
        assertTrue(on("Shahrzad.S01E01.720p.mkv", "shahrzad.s01e02.mkv")); assertTrue(on("Show.S01E12.mkv", "Show.S02E01.mkv")); assertTrue(on("S01E01.mkv", "S01E02.mkv"))
        assertFalse(on("Shahrzad.S01E12.mkv", "Zakhm.S01E01.mkv")); assertFalse(on("The.Matrix.1999.mkv", "The.Mummy.1999.mkv")); assertFalse(on("Show.S01E12.mkv", "The.Matrix.1999.mkv")); assertFalse(on("1.mp3", "2.mp3"))
    }

    @Test fun nothingOutside() {
        put("a.mkv"); put("Android/data/secret"); File(tmp.root, "outside").writeText("x")
        fun remove(path: String): String? = try { Bin(root, { 2L }, 1L).put(Filing.at(root, path)); null } catch (e: No) { e.message }
        for (p in listOf("../outside", "..", "a/../../outside", "Android/data/secret", "Android", "nothing")) { assertNull(p, Folder.find(root, p)); assertNotNull(p, remove(p)) }
        assertNotNull("the place itself", remove("")); assertNotNull(remove("./"))
        assertTrue(File(tmp.root, "outside").exists() && root.exists())
        assertNull(remove("a.mkv")); assertFalse(File(root, "a.mkv").exists())
    }
}

class FilmsStoreTest {
    @get:Rule val tmp = TemporaryFolder()
    private var now = 2_000_000L
    private var room = 10_000_000_000L
    private var saved: String? = null
    private var flash = true
    private fun home(place: String) = File(tmp.root, place).takeIf { place == "box" || (place == "F1" && flash) }?.also { it.mkdirs() }
    private fun films() = Films(saved, { saved = it }, { now }, 1_000_000L, { room }, home = ::home)
    private fun Films.film(name: String = "a.mkv", size: Long = 6, keep: String = Films.NEVER, place: String = "box") = add(name, size, Films.PHONE, "", keep, place).first!!
    private val hour = 3_600_000L

    @Test fun comesInPieces() {
        val all = films(); val f = all.film()
        assertEquals(Films.WAITING, f.state)
        assertNull(all.piece(f, 0, "abc".toByteArray())); assertEquals(3, f.got); assertEquals(Films.COMING, f.state)
        assertNull(all.piece(f, 0, "abc".toByteArray())); assertNull(all.piece(f, 5, "x".toByteArray())); assertEquals("only what comes next", 3, f.got)
        assertNotNull("more than was said", all.piece(f, 3, "defg".toByteArray()))
        assertNull(all.piece(f, 3, "def".toByteArray()))
        assertEquals(Films.READY, f.state); assertEquals("abcdef", all.file(f)!!.readText())
        assertNull(f.until)
    }

    @Test fun goesOnAfterAPowerCut() {
        val size = 10L * 1024 * 1024
        films().let { all -> val f = all.film(size = size); assertNull(all.piece(f, 0, ByteArray(6 * 1024 * 1024))) }
        val all = films()
        val f = all.film(size = size, keep = "2d")
        assertEquals("the last piece may not have reached the disk", 2L * 1024 * 1024, f.got)
        assertEquals(1, all.list().size); assertEquals("2d", f.keep)
        assertEquals(2, all.also { it.film(size = size + 1) }.list().size)
    }

    @Test fun roomIsLookedAtFirst() {
        val all = films(); room = Films.RESERVE + 1000
        assertTrue(all.add("a.mkv", 1001, Films.PHONE, "", Films.SEEN, "box").second!!.contains("جا نیست"))
        val f = all.film(size = 700)
        assertEquals("the one on its way has its place", 300, all.free("box"))
        assertNotNull(all.add("b.mkv", 301, Films.PHONE, "", Films.SEEN, "box").second)
        assertNull(all.remove(f)); assertEquals(1000, all.free("box"))
        assertEquals("a flash may be filled", Films.RESERVE + 1000, all.free("F1"))
        assertNotNull(all.add("b.mkv", 1, Films.PHONE, "", "sometime", "box").second)
        assertNotNull(all.add("b.mkv", 1, Films.PHONE, "", Films.SEEN, "F2").second)
        assertFalse(Films.noRoom(2, 1, false).fa.contains("سطل")); assertTrue("what is in the bin takes room too", Films.noRoom(2, 1, true).fa.contains("سطل"))
    }

    /** The one before the TV and each phone read it in their own language, after a restart too. */
    @Test fun whyItDidNotComeInBothLanguages() {
        val all = films(); val f = all.film(); all.stop(f, Films.noRoom(2_100_000_000, 700_000_000, false))
        for (g in listOf(f, films().find(f.id)!!)) {
            assertEquals(Films.STOPPED, g.state); assertTrue(g.said, "۲٫۱ گیگ" in g.said && "۷۰۰ مگ" in g.said)
            assertEquals("No room: this is 2.1 GB and 700 MB is free. Delete something first.", Tongue.speaking(Tongue.EN) { g.said })
        }
        fun told() = films().json().getJSONObject(0).getString("said")
        assertEquals(f.said, told()); assertEquals("No room: this is 2.1 GB and 700 MB is free. Delete something first.", Tongue.speaking(Tongue.EN) { told() })
        // one from before 0.13 has only the Persian
        val said = f.said; saved = saved!!.replace("saidEn", "once"); assertEquals(said, told())
        val en = Tongue.speaking(Tongue.EN) { told() }; assertTrue(en, en.isNotEmpty() && en.none { it in '\u0600'..'\u06ff' })
        films().let { again -> again.go(again.find(f.id)!!) }; assertEquals("", told())
    }

    @Test fun goesByItself() {
        val all = films()
        fun done(keep: String) = all.film("$keep.mkv", 1, keep).also { all.piece(it, 0, ByteArray(1)) }
        val seen = done(Films.SEEN); val two = done("2d"); val week = done("7d"); val stays = done(Films.NEVER)
        now += 47 * hour; assertTrue(all.sweep(null).isEmpty())
        now += 2 * hour; assertEquals(listOf(two), all.sweep(null)); assertFalse(File(home("box"), two.id).exists())
        now += 200 * hour; assertTrue("not from under somebody’s eyes", all.sweep(week.id).isEmpty()); assertEquals(listOf(week), all.sweep(null))
        // half seen it stays, to its end it goes half an hour later
        all.reached(seen, 50 * 60_000, 100 * 60_000, false); now += 900 * hour; assertTrue(all.sweep(null).isEmpty())
        all.reached(seen, 97 * 60_000, 100 * 60_000, false); assertEquals(now + Films.GRACE, seen.until); assertTrue(all.sweep(null).isEmpty())
        all.reached(seen, 60_000, 100 * 60_000, true); assertNull("begun again", seen.until)
        all.reached(seen, 97 * 60_000, 100 * 60_000, false); all.stay(seen); now += hour; assertTrue(all.sweep(null).isEmpty())
        all.keep(seen, Films.SEEN); assertEquals(listOf(seen), all.sweep(null))
        assertEquals(listOf(stays), all.list())
        assertEquals(listOf(stays.id), films().list().map { it.id })
    }

    /** One of the archive that is kept on the box. */
    @Test fun aPartOfTheArchive() {
        val all = films(); val url = "https://a.ir/1.mp4?key=secret"
        fun add(part: String) = all.add("خانه‌ی سبز 2001 · فصل ۱ · قسمت ۱.mp4", 0, Films.ARCHIVE, url, Films.SEEN, "box", part)
        val f = add("a:1").first!!; assertEquals(f, all.of("a:1")); assertNull(all.of("a:2")); assertNull(all.of("")); assertEquals("no guessing at a name the archive gave", "خانه‌ی سبز 2001 · فصل ۱ · قسمت ۱", f.title)
        assertEquals("the same part is there once", f, add("a:1").first); assertEquals("another one with the same name is another", 2, add("a:2").let { all.list().size }); assertEquals(f, all.next())
        all.stop(f, Films.TOO_LARGE); add("a:1"); assertEquals("asked for again it is tried again", "", f.said)
        all.told(f, 1, ""); all.piece(f, 0, ByteArray(1)); assertEquals(Films.READY, f.state); assertEquals(f, add("a:1").first); assertEquals(Films.READY, f.state)
        assertEquals("a:1", films().of("a:1")!!.of); assertFalse("the key in it is nobody's to know", "secret" in "${all.json()}")
        all.reached(f, 97 * 60_000, 100 * 60_000, false); now += hour; assertTrue("it plays under the archive's name", all.sweep("a:1").isEmpty()); assertEquals(listOf(f), all.sweep("")); assertNull(all.of("a:1"))
    }

    @Test fun aWrongClockTakesNothing() {
        now = 5
        val all = films(); val f = all.film("a.mkv", 1, "2d"); all.piece(f, 0, ByteArray(1))
        now = 900 * hour; assertTrue("its days begin with the right clock", all.sweep(null).isEmpty()); assertEquals(now + 48 * hour, f.until)
        now = 10; assertTrue(all.sweep(null).isEmpty())
    }

    @Test fun aFlashThatIsAway() {
        val all = films(); val f = all.film("a.mkv", 1, "2d", "F1"); all.piece(f, 0, ByteArray(1)); File(home("F1"), "of-another-tv").mkdirs(); File(home("box"), "left-behind").mkdirs()
        flash = false; now += 100 * hour
        assertTrue(all.list().isEmpty()); assertTrue(all.sweep(null).isEmpty()); assertNotNull(all.remove(f))
        assertFalse(File(tmp.root, "box/left-behind").exists())
        flash = true; assertEquals(1, all.list().size); assertEquals(listOf(f), all.sweep(null)); assertTrue(File(tmp.root, "F1/of-another-tv").exists())
        saved = "broken"; File(home("box"), "a-film").mkdirs(); films().sweep(null); assertTrue("an unread list takes nothing", File(tmp.root, "box/a-film").exists())
    }
}

class FetchTest {
    @get:Rule val tmp = TemporaryFolder()
    private val film = ByteArray(700_000) { (it * 31 % 251).toByte() }

    /** A site: a film, a page that has some, one behind a login, and a line that breaks. */
    private inner class Site : NanoHTTPD("127.0.0.1", 0) {
        val asked = ArrayList<String>()
        @Volatile var breaks = false
        @Volatile var tag = "\"one\""
        @Volatile var ranges = true
        override fun serve(s: IHTTPSession): Response {
            val range = s.headers["range"]; asked += "${s.uri} $range"
            return when (s.uri) {
                "/get" -> newFixedLengthResponse(Response.Status.REDIRECT, "text/html", "").apply { addHeader("Location", "/f/The.Film.2020.mkv?k=1") }
                "/f/The.Film.2020.mkv" -> {
                    val from = if (ranges && (s.headers["if-range"] ?: tag) == tag) range?.substringAfter('=')?.substringBefore('-')?.toInt() ?: 0 else 0
                    val body = film.copyOfRange(from, film.size)
                    val cut = if (breaks) object : ByteArrayInputStream(body) {
                        private var left = 300_000
                        override fun read(b: ByteArray, off: Int, len: Int): Int = if (left <= 0) throw java.io.IOException("cut") else super.read(b, off, minOf(len, left)).also { left -= it }
                    } else ByteArrayInputStream(body)
                    newFixedLengthResponse(if (ranges) Response.Status.PARTIAL_CONTENT else Response.Status.OK, "application/octet-stream", cut, body.size.toLong())
                        .apply { addHeader("ETag", tag); if (ranges) addHeader("Content-Range", "bytes $from-${film.size - 1}/${film.size}") }
                }
                "/page.html" -> newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", """<a href="/f/The.Film.2020.mkv?a=1&amp;b=2">۷۲۰</a> <a href='http://x.ir/S01E01.mp4'>x</a> <a href="/about">y</a> <a href="/f/The.Film.2020.mkv?a=1&amp;b=2">again</a>""")
                "/empty.html" -> newFixedLengthResponse(Response.Status.OK, "text/html", "<p>nothing</p>")
                "/zip" -> newFixedLengthResponse(Response.Status.OK, "application/zip", "zip").apply { addHeader("Content-Disposition", "attachment; filename=\"a.zip\"") }
                else -> newFixedLengthResponse(Response.Status.FORBIDDEN, "text/html", "no")
            }
        }
        fun at(path: String) = "http://127.0.0.1:$listeningPort$path"
    }

    /** What came past the VPN, as it is told for the box's use of the internet. */
    private var taken = 0L

    private fun with(use: (Site, Films, Fetch) -> Unit) {
        val site = Site().apply { start(1_000, true) }
        try {
            val films = Films(null, {}, { 2_000_000L }, 1L, { 10_000_000_000L }) { File(tmp.root, it).also { d -> d.mkdirs() } }
            use(site, films, Fetch(films, { n, vpn -> if (!vpn) taken += n }) { null })
        } finally { site.stop() }
    }

    @Test fun bringsAFilm() = with { site, films, fetch ->
        assertNull(fetch.work())
        val id = fetch.begin(site.at("/get"), Films.SEEN, "box").getString("id"); val f = films.find(id)!!
        assertEquals("The.Film.2020.mkv", f.name); assertEquals(film.size.toLong(), f.size)
        assertEquals(0L, fetch.work()); assertEquals(Films.READY, f.state); assertArrayEquals(film, films.file(f)!!.readBytes())
        assertNull(fetch.work()); assertEquals(film.size.toLong(), taken)
    }

    /** One of the archive: straight there whatever the VPN does, to the address it has by now, and its subtitles before it. */
    @Test fun bringsOneOfTheArchive() = with { site, films, _ ->
        var now = "/secret"; val brought = ArrayList<Long>(); val nowhere = java.net.Proxy(java.net.Proxy.Type.SOCKS, java.net.InetSocketAddress("127.0.0.1", 1))
        val fetch = Fetch(films, where = { site.at(now) }, beside = { brought += it.got; films.sub(it, "فارسی.srt", "1".toByteArray()) }) { nowhere }
        val f = films.add("باران.mkv", 0, Films.ARCHIVE, site.at("/old"), Films.SEEN, "box", "a:1").first!!
        fetch.work(); assertEquals(Films.STOPPED, f.state); assertTrue(f.said, "۴۰۳" in f.said); assertTrue(site.asked.none { "/old" in it })
        now = "/f/The.Film.2020.mkv?k=2"; films.go(f); site.breaks = true; fetch.work(); assertTrue(f.got > 0); site.breaks = false; assertEquals(0L, fetch.work())
        assertArrayEquals(film, films.file(f)!!.readBytes()); assertEquals("not again in the middle of it", listOf(0L, 0L), brought); assertEquals(listOf("فارسی.srt"), Folder.subs(films.file(f)!!).map { it.name })
    }

    @Test fun goesOnWhereTheLineBroke() = with { site, films, fetch ->
        val f = films.find(fetch.begin(site.at("/get"), Films.SEEN, "box").getString("id"))!!
        site.breaks = true
        assertTrue(fetch.work()!! > 0); val got = f.got; assertTrue("$got", got in 1..300_000)
        site.breaks = false; assertEquals(0L, fetch.work())
        assertTrue(site.asked.last(), site.asked.last().endsWith("bytes=$got-")); assertArrayEquals(film, films.file(f)!!.readBytes())
    }

    @Test fun beginsAgainWhenItMust() = with { site, films, fetch ->
        val f = films.find(fetch.begin(site.at("/get"), Films.SEEN, "box").getString("id"))!!
        site.breaks = true; fetch.work(); assertTrue(f.got > 0)
        // another file by the same name, then a site that cannot go on in the middle
        site.tag = "\"two\""; site.breaks = false
        repeat(3) { if (f.state != Films.READY) fetch.work() }
        assertArrayEquals(film, films.file(f)!!.readBytes())
        val g = films.find(fetch.begin(site.at("/f/The.Film.2020.mkv?again"), Films.SEEN, "box").getString("id"))!!
        site.breaks = true; fetch.work(); site.breaks = false; site.ranges = false
        assertEquals(0L, fetch.work()); assertArrayEquals(film, films.file(g)!!.readBytes())
    }

    @Test fun aFolderThatWentIsMadeAgain() = with { site, films, fetch ->
        val f = films.find(fetch.begin(site.at("/f/The.Film.2020.mkv"), Films.SEEN, "box").getString("id"))!!
        films.file(f)!!.parentFile!!.deleteRecursively()
        assertEquals(0L, fetch.work()); assertArrayEquals(film, films.file(f)!!.readBytes())
        // in the middle of it: no film with a hole, and the next try begins at its first byte
        val g = films.find(fetch.begin(site.at("/f/The.Film.2020.mkv?again"), Films.SEEN, "box").getString("id"))!!
        site.breaks = true; fetch.work(); site.breaks = false; assertTrue(g.got > 0)
        films.file(g)!!.parentFile!!.deleteRecursively()
        fetch.work(); assertEquals(Films.STOPPED, g.state); assertFalse(films.file(g)!!.exists())
        films.go(g); assertEquals(0L, g.got); assertEquals(0L, fetch.work()); assertArrayEquals(film, films.file(g)!!.readBytes())
    }

    @Test fun pagesAndRefusals() = with { site, films, fetch ->
        val choose = fetch.begin(site.at("/page.html"), Films.SEEN, "box").getJSONArray("choose")
        assertEquals(listOf(site.at("/f/The.Film.2020.mkv?a=1&b=2") to "The.Film.2020.mkv", "http://x.ir/S01E01.mp4" to "S01E01.mp4"), (0 until choose.length()).map { choose.getJSONObject(it).let { o -> o.getString("url") to o.getString("name") } })
        for (p in listOf("/empty.html", "/zip", "/secret")) assertTrue(p, fetch.begin(site.at(p), Films.SEEN, "box").has("error"))
        assertTrue(fetch.begin("https://youtu.be/abc", Films.SEEN, "box").getString("error").contains("یوتیوب"))
        assertTrue(fetch.begin("http://127.0.0.1:1/a.mkv", Films.SEEN, "box").has("error"))
        assertTrue(films.list().isEmpty())
        // a link that has died since
        val (f, _) = films.add("a.mkv", 5, Films.LINK, site.at("/secret"), Films.SEEN, "box")
        fetch.work(); assertEquals(Films.STOPPED, f!!.state); assertTrue(f.said, f.said.contains("۴۰۳")); assertEquals("The site won’t give this file (403). The link may be old, or it needs a login.", Tongue.speaking(Tongue.EN) { f.said }); assertNull(films.next())
    }

    @Test fun names() {
        fun name(said: String?, url: String, type: String = "application/octet-stream") = Fetch.nameOf(said, URL(url), type)
        assertEquals("فیلم.mkv", name(null, "http://a.ir/%D9%81%DB%8C%D9%84%D9%85.mkv?x=1")); assertEquals("a b+c.mp4", name("attachment; filename=\"a b+c.mp4\"", "http://a.ir/x"))
        assertEquals("فیلم.mp4", name("attachment; filename=x; filename*=UTF-8''%D9%81%DB%8C%D9%84%D9%85.mp4", "http://a.ir/x"))
        assertEquals("watch.mp4", name(null, "http://a.ir/watch", "video/mp4")); assertEquals("film.mkv", name(null, "http://a.ir/", "video/x-matroska"))
        assertEquals("live.m3u8", name(null, "http://a.ir/live.m3u8"))
    }
}
