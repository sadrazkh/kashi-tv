package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.util.Collections

private const val A = "UCaaaaaaaaaaaaaaaaaaaaaa"
private const val B = "UCbbbbbbbbbbbbbbbbbbbbbb"
private fun id(n: Int) = "video-%05d".format(n)

/** As YouTube writes it: the feed's own channel id lacks its UC, and each title is there twice. */
private fun feed(channel: String, name: String, vararg videos: Pair<Int, String>) = """<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=$channel"/>
 <yt:channelId>${channel.drop(2)}</yt:channelId><title>$name</title><author><name>$name</name></author><published>2007-08-23T00:34:43+00:00</published>
""" + videos.joinToString("") { (n, title) -> """ <entry><id>yt:video:${id(n)}</id><yt:videoId>${id(n)}</yt:videoId><yt:channelId>$channel</yt:channelId><title>$title</title>
  <author><name>$name</name></author><published>2026-12-%02dT20:00:01+00:00</published><updated>2026-12-26T21:21:01+00:00</updated>
  <media:group><media:title>$title, again</media:title><media:description>x</media:description></media:group></entry>
""".format(n) } + "</feed>"

private fun no(vararg reasons: String, limit: String = "") = """{"error":{"code":400,"message":"API key not valid.","errors":[{"reason":"${reasons[0]}"}],"details":[{"reason":"${reasons.last()}","metadata":{"quota_limit":"$limit"}}]}}"""

class TubeTalkTest {
    @Test fun onlyWhatIsAnIdIsOne() {
        assertTrue(TubeTalk.isVideo("a-B_3456789")); assertTrue(TubeTalk.isChannel(A))
        for (bad in listOf("", "short", "a-B_34567890", "../../../ab", "a-B_345678\n", "a-B_345&x=1")) assertFalse(bad, TubeTalk.isVideo(bad))
        for (bad in listOf("", "UC1", A + "a", "XX" + A.drop(2), A.dropLast(1) + "/", A + "\n")) assertFalse(bad, TubeTalk.isChannel(bad))
        assertNull(Video.of(JSONObject().put("id", "x").put("title", "t")))
    }

    @Test fun aChannelsFeedIsRead() {
        val (c, videos) = TubeTalk.feed(A, feed(A, "گوگوش &amp; دوستان", 3 to "آهنگ &quot;پل&quot; &lt;زنده&gt;", 2 to "دومی"))
        assertEquals(Channel(A, "گوگوش & دوستان"), c)
        assertEquals(Video(id(3), "آهنگ \"پل\" <زنده>", "گوگوش & دوستان", A, TubeTalk.time("2026-12-03T20:00:01Z")), videos[0])
        assertEquals(listOf(id(3), id(2)), videos.map { it.id })
        assertTrue(TubeTalk.feed(A, feed(A, "تازه")).second.isEmpty())
        for (bad in listOf("", "<html></html>", "<!DOCTYPE feed [<!ENTITY a \"b\">]><feed></feed>")) try { TubeTalk.feed(A, bad); throw AssertionError(bad) } catch (e: IOException) { }
    }

    @Test fun whatASearchFoundIsRead() {
        val (videos, channels) = TubeTalk.found("""{"items":[
            {"id":{"kind":"youtube#channel","channelId":"$A"},"snippet":{"title":"Tom &amp; Jerry","channelTitle":"Tom &amp; Jerry"}},
            {"id":{"kind":"youtube#video","videoId":"${id(1)}"},"snippet":{"title":"It&#39;s &quot;گل&quot; &amp;lt; &nosuch;","channelTitle":"R&amp;B","channelId":"$B","publishedAt":"2026-12-01T00:00:00Z","liveBroadcastContent":"live"}},
            {"id":{"kind":"youtube#video","videoId":"../bad"},"snippet":{"title":"x"}},
            {"id":{"kind":"youtube#playlist","playlistId":"x"},"snippet":{"title":"x"}}]}""")
        assertEquals(listOf(Channel(A, "Tom & Jerry")), channels)
        assertEquals(listOf(Video(id(1), "It's \"گل\" &lt; &nosuch;", "R&B", B, TubeTalk.time("2026-12-01T00:00:00Z"), 0, true)), videos)
        val full = TubeTalk.filled(videos + videos[0].copy(id = id(2)), """{"items":[{"id":"${id(1)}","contentDetails":{"duration":"PT1H2M3S"},"snippet":{"liveBroadcastContent":"none"}}]}""")
        assertEquals(3_723_000L, full[0].length); assertFalse(full[0].live); assertEquals(0L, full[1].length)
        assertTrue(TubeTalk.found("{}").first.isEmpty())
    }

    @Test fun timesAndLengths() {
        assertEquals(1_766_520_001_000, TubeTalk.time("2025-12-23T20:00:01+00:00")); assertEquals(0L, TubeTalk.time("yesterday"))
        assertEquals(listOf(213_000L, 90_000_000L, 0L, 0L, 0L), listOf("PT3M33S", "P1DT1H", "P0D", "", "3:33").map(TubeTalk::length))
    }

    @Test fun googlesNoIsToldApart() {
        fun said(body: String) = TubeTalk.trouble(body).let { it.said to it.tv }
        assertEquals(TubeTalk.WRONG to true, said(no("badRequest", "API_KEY_INVALID")))
        assertEquals(TubeTalk.OFF to true, said(no("accessNotConfigured", "SERVICE_DISABLED")))
        assertEquals(TubeTalk.LIMITED to true, said(no("forbidden", "API_KEY_SERVICE_BLOCKED")))
        assertEquals(TubeTalk.SPENT to true, said(no("quotaExceeded")))
        assertEquals(TubeTalk.SPENT to true, said(no("rateLimitExceeded", "RATE_LIMIT_EXCEEDED", limit = "defaultSearchPerDayPerProject")))
        assertEquals(TubeTalk.SOON to false, said(no("rateLimitExceeded", "RATE_LIMIT_EXCEEDED", limit = "defaultPerMinutePerProject")))
        for (odd in listOf("", "<html>", "{}", "[]", no("backendError"))) assertEquals(odd, TubeTalk.ODD to false, said(odd))
    }

    @Test fun aChannelIsFoundByWhatIsPasted() {
        fun at(s: String) = TubeTalk.lead(s)?.let { listOf(it.id, it.video, it.page, it.ask.substringAfter("snippet&")).joinToString("|") }
        for (s in listOf(A, "https://www.youtube.com/channel/$A", "youtube.com/channel/$A/videos?view=0", "http://m.youtube.com/channel/$A#x")) assertEquals(s, "$A|||", at(s))
        for (s in listOf("@Googoosh", "https://youtube.com/@Googoosh?si=abc", "https://www.youtube.com/@Googoosh/videos")) assertEquals(s, "||@Googoosh|forHandle=Googoosh", at(s))
        assertEquals("||@%DA%AF%D9%84|forHandle=%DA%AF%D9%84", at("@گل")); assertEquals(at("@گل"), at("https://www.youtube.com/@%DA%AF%D9%84"))
        assertEquals("||user/BBC|forUsername=BBC", at("https://www.youtube.com/user/BBC")); assertEquals("||c/BBC|", at("https://www.youtube.com/c/BBC"))
        for (s in listOf("https://www.youtube.com/watch?app=desktop&v=${id(1)}&t=3", "https://youtu.be/${id(1)}?si=x", "youtube.com/shorts/${id(1)}", "https://www.youtube.com/live/${id(1)}")) assertEquals(s, "|${id(1)}||", at(s))
        for (s in listOf("", "گوگوش", "@", "@a b", "https://example.com/channel/$A", "https://notyoutube.com/@a", "https://youtube.com.evil.example/@a", "https://www.youtube.com/", "https://www.youtube.com/channel/UC1", "https://www.youtube.com/watch?v=x", "https://www.youtube.com/playlist?list=x"))
            assertNull(s, at(s))
    }

    @Test fun aPageLeadsToItsFeedAndNotPastAConsent() {
        assertEquals(A, TubeTalk.channelOf("""<a href="/channel/$B"><link rel="alternate" type="application/rss+xml" title="RSS" href="https://www.youtube.com/feeds/videos.xml?channel_id=$A">"""))
        assertNull(TubeTalk.channelOf("<html>Before you continue</html>"))
        val at = "https://www.youtube.com/@a"
        assertEquals("https://m.youtube.com/@a", TubeTalk.onward(at, "https://m.youtube.com/@a")); assertEquals("https://www.youtube.com/@b", TubeTalk.onward(at, "/@b"))
        for (to in listOf("https://consent.youtube.com/m?continue=x", "https://example.com/", "http://www.youtube.com/@a", "https://notyoutube.com/", "file:///etc/hosts")) assertNull(to, TubeTalk.onward(at, to))
    }
}

class TubeBoxTest {
    private val dir = Files.createTempDirectory("tube").toFile()
    @After fun clean() { dir.deleteRecursively() }

    private val saved = HashMap<String, String?>()
    private var now = 1_800_000_000_000
    private var way = true
    private val says = Collections.synchronizedMap(LinkedHashMap<String, TubeBox.Page>())
    private val asked = Collections.synchronizedList(mutableListOf<String>())
    private var opened = ""
    private var tv: String? = null
    private val KEY = "a-key-only-of-this-test"
    private fun box() = TubeBox(File(dir, "youtube.json"), File(dir, "pictures"), object : TubeBox.Kept {
        override fun get(name: String) = saved[name]
        override fun put(name: String, value: String?) { saved[name] = value }
    }, { url, key, _ ->
        asked += url
        if (!way) throw IOException("no way to $url")
        assertEquals(url, url.startsWith("https://www.googleapis.com/youtube/v3/"), key != null)          // the key goes to Google's API, and nowhere else
        assertFalse(url, KEY in url)
        says.entries.firstOrNull { url.contains(it.key) }?.value ?: TubeBox.Page(404, ByteArray(0))
    }, { opened = it; tv }, { now })

    private fun say(part: String, body: String, code: Int = 200, to: String? = null) { says[part] = TubeBox.Page(code, body.toByteArray(), to) }
    private fun JSONObject.ids(of: String = "videos") = getJSONArray(of).objects().map { it.getString("id") }
    private fun TubeBox.settled(): JSONObject { repeat(200) { all().let { if (!it.getBoolean("busy")) return it }; Thread.sleep(20) }; throw AssertionError("still busy") }
    private fun lengths(vararg of: Pair<Int, String>, live: Int = 0) = """{"items":[${of.joinToString(",") { (n, l) -> """{"id":"${id(n)}","contentDetails":{"duration":"$l"},"snippet":{"channelId":"$A","channelTitle":"گوگوش","liveBroadcastContent":"${if (n == live) "live" else "none"}"}}""" }}]}"""

    @Test fun withoutAnythingItIsEmptyAndAsksNothing() {
        val o = box().all()
        assertEquals("[false,[],[],[],[],false,false]", JSONArray(listOf("key", "channels", "fresh", "seen", "kept", "busy", "failed").map { o.get(it) }).toString()); assertTrue(asked.isEmpty())
    }

    @Test fun theChannelsAreReadAndStayOverARestart() {
        say("channel_id=$A", feed(A, "گوگوش", 5 to "پنج", 1 to "یک")); say("channel_id=$B", feed(B, "ابی", 3 to "سه"))
        val b = box()
        assertEquals(A, b.mine(A, "اسمی از گوشی", true).getString("id")); b.mine(B, "", true)
        val first = b.all(); assertTrue(first.getBoolean("busy"))
        val o = b.settled(); assertEquals(listOf(id(5), id(3), id(1)), o.ids("fresh")); assertFalse(o.getBoolean("failed"))
        assertEquals(listOf("گوگوش", "ابی"), o.getJSONArray("channels").objects().map { it.getString("name") })
        val before = asked.size; now += 14 * 60_000; b.settled(); assertEquals(before, asked.size)               // not yet old

        now += 2 * 60_000; way = false
        val again = box(); assertEquals(3, again.all().ids("fresh").size)                                        // at once, and with no way out
        val off = again.settled(); assertTrue(off.getBoolean("failed")); assertEquals(3, off.ids("fresh").size)
        assertEquals("گوگوش", again.channel(A).getString("name"))                                                // it is kept, so its page opens too
        assertEquals(TubeTalk.NO_WAY.fa, again.channel("UC" + "c".repeat(22)).getString("error"))

        way = true; now += 60_000; say("channel_id=$A", feed(A, "گوگوش", 6 to "شش", 5 to "پنج")); says.remove("channel_id=$B")
        val back = again.settled(); assertEquals(listOf(id(6), id(5), id(3)), back.ids("fresh")); assertFalse(back.getBoolean("failed"))
        again.mine(B, "", false); assertEquals(listOf(id(6), id(5)), again.all().ids("fresh")); assertEquals(1, box().all().getJSONArray("channels").length())
    }

    @Test fun aKeyIsTriedBeforeItIsKept() {
        val b = box()
        assertEquals(TubeTalk.WRONG.fa, b.key("کلید")); assertEquals(TubeTalk.WRONG.fa, b.key("short")); assertTrue(asked.isEmpty())     // it goes into a header
        say("part=id", no("badRequest", "API_KEY_INVALID"), 400); assertEquals(TubeTalk.WRONG.fa, b.key(KEY)); assertNull(saved["key"])
        say("part=id", no("accessNotConfigured", "SERVICE_DISABLED"), 403); assertEquals(TubeTalk.OFF.fa, b.key(KEY)); assertNull(saved["key"])
        way = false; assertEquals(TubeTalk.NO_WAY.fa, b.key(KEY)); assertNull(saved["key"]); way = true
        say("part=id", """{"items":[]}"""); assertNull(b.key(KEY)); assertEquals(KEY, saved["key"])
        assertTrue(b.all().getBoolean("key")); assertFalse(KEY in b.all().toString())
        assertNull(b.key("")); assertNull(saved["key"]); assertFalse(b.all().getBoolean("key"))
    }

    @Test fun aSearchIsAskedOnceADay() {
        val b = box(); val none = b.search("گوگوش"); assertTrue(none.getBoolean("tv")); assertEquals(TubeTalk.ON_TV.fa, none.getString("error")); assertTrue(asked.isEmpty())
        saved["key"] = KEY
        say("/search?", """{"items":[{"id":{"kind":"youtube#video","videoId":"${id(1)}"},"snippet":{"title":"پل","channelTitle":"گوگوش","channelId":"$A"}},{"id":{"kind":"youtube#channel","channelId":"$A"},"snippet":{"title":"گوگوش"}}]}""")
        say("contentDetails", lengths(1 to "PT4M"))
        val o = b.search("Googoosh  پل"); assertEquals(listOf(id(1)), o.ids()); assertEquals(240_000L, o.getJSONArray("videos").getJSONObject(0).getLong("length")); assertFalse(o.getJSONArray("channels").getJSONObject(0).getBoolean("mine"))
        assertEquals(2, asked.size); assertTrue(asked[0], asked[0].endsWith("&q=Googoosh++%D9%BE%D9%84"))
        b.mine(A, "گوگوش", true); assertTrue(b.search("googoosh پل").getJSONArray("channels").getJSONObject(0).getBoolean("mine")); assertEquals(2, asked.size)
        now += 25 * 3_600_000L; say("/search?", no("quotaExceeded"), 403)
        val spent = b.search("googoosh پل"); assertTrue(spent.getBoolean("tv")); assertEquals(TubeTalk.SPENT.fa, spent.getString("error"))
        say("/search?", no("badRequest", "API_KEY_INVALID"), 400)
        val bad = b.search("مرضیه"); assertTrue(bad.getBoolean("tv")); assertEquals("who looks for a song hears nothing of keys", TubeTalk.ON_TV.fa, bad.getString("error"))
        way = false; val lost = b.search("هایده"); assertEquals(TubeTalk.NO_WAY.fa, lost.getString("error")); assertFalse(lost.has("tv"))
    }

    @Test fun lengthsAndLiveComeWithAKey() {
        saved["key"] = KEY; say("channel_id=$A", feed(A, "گوگوش", 5 to "پنج", 1 to "یک")); say("contentDetails", lengths(5 to "P0D", 1 to "PT1M", live = 5))
        val b = box(); b.mine(A, "", true); b.all(); val o = b.settled().getJSONArray("fresh")
        assertEquals("true 0 false 60000", (0..1).joinToString(" ") { o.getJSONObject(it).run { "${getBoolean("live")} ${getLong("length")}" } })
        now += 16 * 60_000; says.remove("contentDetails"); b.all()
        assertEquals(60_000L, b.settled().getJSONArray("fresh").getJSONObject(1).getLong("length"))               // what is known of it stays
    }

    @Test fun whatTheTvTookIsRemembered() {
        say("channel_id=$A", feed(A, "گوگوش", 5 to "پنج")); val b = box()
        assertEquals(TubeTalk.NO_VIDEO.fa, b.play("../../etc/x")); assertEquals("", opened)
        assertEquals(listOf(id(5)), b.channel(A).ids())
        tv = "باز نشد"; assertEquals("باز نشد", b.play(id(5))); assertEquals(0, b.all().getJSONArray("seen").length())
        tv = null; assertNull(b.play(id(5))); assertEquals("https://www.youtube.com/watch?v=${id(5)}", opened)
        assertNull(b.play(id(9))); assertNull(b.play(id(5)))
        val again = box().all().getJSONArray("seen"); assertEquals(listOf("پنج", "یک ویدیو"), again.objects().map { it.getString("title") })
        assertEquals("one that no list told of", "A video", Tongue.speaking(Tongue.EN) { box().all().getJSONArray("seen").getJSONObject(1).getString("title") })
        for (n in 10..40) b.play(id(n)); assertEquals(20, b.all().getJSONArray("seen").length()); assertEquals(id(40), b.all().ids("seen")[0])
        assertNull(box().play(id(5))); assertEquals("پنج", box().all().getJSONArray("seen").getJSONObject(0).getString("title"))      // told of before the restart
        assertEquals("as an app's player calls it", id(5), box().seen(" پنج ")); assertNull(box().seen("شش")); assertNull(box().seen(""))
    }

    @Test fun aVideoThatCameAsALinkGetsItsNameAfterwards() {
        say("oembed", """{"title":"پل","author_name":"گوگوش","author_url":"https://www.youtube.com/@googoosh"}"""); val b = box()
        assertNull(b.play(id(7))); fun first() = b.all().getJSONArray("seen").getJSONObject(0)
        repeat(200) { if (first().getString("title") != "پل") Thread.sleep(20) }
        assertEquals("پل گوگوش", first().run { getString("title") + " " + getString("by") }); assertEquals(1, asked.size)
        assertNull(b.play(id(7))); assertEquals("پل", box().all().getJSONArray("seen").getJSONObject(0).getString("title")); assertEquals("asked for once", 1, asked.size)
    }

    @Test fun whatIsPutByForLaterStays() {
        say("channel_id=$A", feed(A, "گوگوش", 5 to "پنج", 6 to "شش")); val b = box()
        assertEquals("one that was never told of", TubeTalk.NO_VIDEO.fa, b.keep(id(5), true)); b.channel(A)
        assertNull(b.keep(id(5), true)); assertNull(b.keep(id(6), true)); assertNull(b.keep(id(5), true))
        assertEquals(listOf(id(5), id(6)), box().all().ids("kept")); assertEquals("", opened)
        assertNull(b.keep(id(5), false)); assertNull(b.keep(id(9), false)); assertEquals(listOf("شش"), box().all().getJSONArray("kept").objects().map { it.getString("title") })
    }

    @Test fun aChannelIsAddedByItsLink() {
        val b = box(); fun add(s: String) = b.mine(s).let { it.optString("error").ifEmpty { it.getString("id") + " " + it.getString("name") } }
        assertEquals(TubeTalk.NO_LINK.fa, add("گوگوش")); assertTrue(asked.isEmpty())
        assertEquals(TubeTalk.NO_CHANNEL.fa, add("youtube.com/channel/$B"))
        say("channel_id=$A", feed(A, "گوگوش", 5 to "پنج")); say("/@Googoosh", "", 302, "https://www.youtube.com/@googoosh"); say("/@googoosh", """<link rel="alternate" type="application/rss+xml" title="RSS" href="https://www.youtube.com/feeds/videos.xml?channel_id=$A">""")
        assertEquals("$A گوگوش", add("@Googoosh")); assertEquals(listOf(id(5)), b.all().ids("fresh"))
        say("oembed", """{"author_name":"گوگوش","author_url":"https://www.youtube.com/@googoosh"}"""); b.mine(A, "", false); assertEquals("$A گوگوش", add("https://youtu.be/${id(5)}"))
        say("/@eu", "", 302, "https://consent.youtube.com/m?continue=x"); assertEquals(TubeTalk.UNREAD.fa, add("@eu")); assertFalse(asked.any { "consent" in it })
        say("/@none", "", 404); assertEquals(TubeTalk.NO_CHANNEL.fa, add("@none"))

        saved["key"] = KEY; b.mine(A, "", false); asked.clear()                                                    // with a key its page is not read
        say("forHandle=eu", """{"items":[{"id":"$B","snippet":{"title":"ابی"}}]}"""); assertEquals("$B ابی", add("@eu"))            // its feed is not there, its name is
        say("contentDetails", lengths(5 to "PT1M")); assertEquals("$A گوگوش", add("https://youtu.be/${id(5)}")); assertFalse(asked.any { "/@" in it || "oembed" in it })
        for (n in 0..27) b.mine("UC%022d".format(n), "x", true)
        assertEquals(30, b.all().getJSONArray("channels").length()); assertTrue(b.mine("UC" + "z".repeat(22), "x", true).getString("error").contains("30")); assertEquals("گوگوش", b.mine(A, "x", true).getString("name"))
        assertTrue(b.mine("UC1", "x", true).has("error"))
        // looked for on another thread, and answered in the phone's language all the same
        say("forHandle=more", """{"items":[{"id":"UC${"y".repeat(22)}","snippet":{"title":"x"}}]}""")
        assertEquals("No more than 30 channels. Remove one first.", Tongue.speaking(Tongue.EN) { b.mine("@more") }.getString("error")); assertTrue(b.mine("@more").getString("error").contains("کانال"))
    }

    @Test fun picturesAreKept() {
        val jpeg = byteArrayOf(-1, -40, 1, 2); says["/vi/${id(1)}/"] = TubeBox.Page(200, jpeg); val b = box()
        assertArrayEquals(jpeg, b.picture(id(1))); assertArrayEquals(jpeg, box().picture(id(1))); assertEquals(1, asked.size)
        assertNull(b.picture(id(2))); assertNull(b.picture(id(2))); assertEquals(2, asked.size)                    // there is none
        way = false; assertNull(b.picture(id(3))); way = true; says["/vi/${id(3)}/"] = TubeBox.Page(200, jpeg); assertArrayEquals(jpeg, b.picture(id(3)))
        says["/vi/${id(4)}/"] = TubeBox.Page(200, "<html>".toByteArray()); assertNull(b.picture(id(4)))
        assertNull(b.picture("../youtube.js")); assertNull(b.picture(""))
    }
}
