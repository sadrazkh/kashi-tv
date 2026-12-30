package ir.kashi.tv

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What comes on by itself at its hour. Day 100 of 1970 was a Saturday, the sixth of its week. */
class DailyTest {
    private var saved: String? = null
    private val all = Daily(null) { saved = it }
    private fun ms(day: Long, minute: Int) = (day * 1440 + minute) * 60_000
    private fun one(time: String, label: String = "اخبار", kind: String = "live", value: String = "bbc", days: List<Any>? = null, id: String = "", on: Boolean? = null) =
        JSONObject().put("id", id).put("time", time).put("label", label).put("kind", kind).put("value", value).apply { days?.let { put("days", JSONArray(it)) }; on?.let { put("on", it) } }
    private fun Daily.set(day: Long, minute: Int, vararg p: JSONObject) = assertTrue(put(JSONArray(p.toList()), day, minute, ms(day, minute)))
    /** What comes at that moment, as the box does it. */
    private fun Daily.comes(day: Long, minute: Int): String? = due(day, minute, ms(day, minute))?.also { went(it.id, Daily.PLAYED, null, day, minute, ms(day, minute)) }?.label
    private fun Daily.look(day: Long, minute: Int) = json(day, minute, ms(day, minute)).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    private fun JSONObject.how() = optJSONObject("went")?.getString("how")

    @Test fun onceOnItsDayAtItsHour() {
        all.set(100, 600, one("09:00", "صبح"), one("20:30"))
        assertNull("nine was an hour before this one was made", all.comes(100, 600)); assertNull(all.comes(100, 1229)); assertTrue(all.look(100, 1229).all { it.isNull("went") })
        assertEquals("اخبار", all.due(100, 1230, ms(100, 1230))!!.label); assertTrue("not on the TV yet: it stays due", all.look(100, 1230)[1].isNull("went"))
        assertEquals("اخبار", all.comes(100, 1231)); assertNull(all.comes(100, 1231)); assertNull(all.comes(100, 1259))
        assertEquals("played", all.look(100, 1300)[1].how()); assertEquals(ms(100, 1231), all.look(100, 1300)[1].getJSONObject("went").getLong("at"))
        assertEquals("the box was off at nine", "صبح", all.comes(101, 540 + Daily.LATE.toInt()))
        assertNull("too late for it", all.comes(102, 541 + Daily.LATE.toInt()))
        val morning = Daily(saved) {}.look(102, 600)[0]; assertEquals("off", morning.how()); assertEquals("its hour, not that of the look", ms(102, 540), morning.getJSONObject("went").getLong("at"))
        assertEquals("اخبار", Daily(saved) {}.comes(102, 1230))
    }

    @Test fun onSomeDays() {
        all.set(100, 600, one("20:30", "شنبه‌ها", days = listOf(6)), one("21:30", "اول هفته", days = listOf(1, 2)), one("23:50", "نیمه‌شب", days = listOf(6)))
        assertEquals(listOf("شنبه‌ها", null, "نیمه‌شب"), listOf(all.comes(100, 1230), all.comes(100, 1290), all.comes(101, 10)))
        assertEquals(listOf(null, null), listOf(all.comes(101, 1230), all.comes(101, 1290)))
        assertEquals(listOf("اول هفته", "اول هفته", null), listOf(all.comes(102, 1290), all.comes(103, 1290), all.comes(104, 1290)))
        assertEquals("nobody missed it on the days between", "played", all.look(106, 5).first { it.getString("label") == "شنبه‌ها" }.how())
        assertEquals("a week later", "شنبه‌ها", all.comes(107, 1230))
        assertEquals("[1,2]", all.look(107, 1231)[1].getJSONArray("days").toString())
        val week = Daily(null) {}; week.set(100, 600, one("20:30", days = (7 downTo 1).toList())); assertEquals("all seven are each day", 0, week.look(100, 601)[0].getJSONArray("days").length())
        assertNotNull(week.due(104, 1230, ms(104, 1230)))
    }

    @Test fun ofTwoTheLaterOne() {
        all.set(100, 600, one("20:00", "فیلم", "film", "f1"), one("20:15"))
        assertEquals("فیلم", all.comes(100, 1200)); assertEquals("اخبار", all.comes(100, 1215))
        // on again at twenty past: the news, and not the film after it
        assertEquals("اخبار", all.comes(101, 1220)); assertNull(all.comes(101, 1220)); assertEquals(listOf("stayed", "played"), all.look(101, 1220).map { it.how() })
    }

    @Test fun whatKeptItAway() {
        all.set(100, 600, one("20:30")); val id = all.due(100, 1230, ms(100, 1230))!!.id
        all.holds(id, Daily.ASLEEP); assertNotNull("the TV may still wake up", all.due(100, 1260, ms(100, 1260))); assertNull(all.due(100, 1261, ms(100, 1261)))
        assertEquals("asleep", all.look(100, 1261)[0].how()); assertEquals("that was yesterday's", "off", all.look(101, 1261)[0].how())
        all.due(102, 1230, ms(102, 1230)); all.holds(id, Daily.FAILED, Words("اینترنت نبود", "There was no internet")); assertEquals("اینترنت نبود", all.look(102, 1261)[0].getJSONObject("went").getString("why"))
        // it came after all
        all.due(103, 1230, ms(103, 1230)); all.holds(id, Daily.ASLEEP); assertEquals("اخبار", all.comes(103, 1240)); assertEquals("played", all.look(103, 1300)[0].how())
    }

    @Test fun aPhoneChangesThem() {
        all.set(100, 600, one("20:30"), one("21:30", "کانال", "tube", "UC" + "a".repeat(22))); val (news, tube) = all.look(100, 600).map { it.getString("id") }
        assertEquals("اخبار", all.comes(100, 1230)); val n = all.n
        all.set(100, 1231, one("20:30", "اخبار شب", id = news)); assertTrue(all.n != n); assertNull("another name is no new turn", all.comes(100, 1232)); assertEquals("played", all.look(100, 1232)[0].how())
        val same = all.n; all.set(100, 1233, one("20:30", "اخبار شب", id = news)); assertEquals("nothing is new", same, all.n)
        all.set(100, 1234, one("20:40", "اخبار شب", id = news)); assertEquals("another hour is", "اخبار شب", all.comes(100, 1240))
        // taken off by the one phone, and still on the list of the other
        assertNull(all.find(tube)); all.set(100, 1241, one("20:40", "اخبار شب", id = news), one("21:30", "کانال", "tube", "UC" + "a".repeat(22), id = tube)); assertEquals(1, all.look(100, 1241).size)
        // off, and on again a little after its hour: that one is over
        all.set(100, 1242, one("20:40", id = news, on = false)); assertNull(all.comes(101, 1240)); assertEquals("nor was it missed", "played", all.look(101, 1300)[0].how())
        all.set(102, 1250, one("20:40", id = news, on = true)); assertNull(all.comes(102, 1251)); assertEquals("اخبار", all.comes(103, 1240))
        all.set(103, 1300, one("20:40", value = "irib", id = news)); assertTrue("what came was another thing", all.look(103, 1300)[0].isNull("went")); assertNull(all.comes(103, 1301))
        // for this very minute
        all.set(104, 700, one("11:40", "الان")); assertEquals("الان", all.comes(104, 700))
    }

    @Test fun twoPhonesAtOnce() {
        val film = one("21:30", "فیلم", "film", "f1"); all.set(100, 600, one("20:30"), film); val (a, b) = all.look(100, 600).map { it.getString("id") }; film.put("id", b)
        fun put(of: Long?, day: Long, minute: Int, vararg p: JSONObject) = all.put(JSONArray(p.toList()), day, minute, ms(day, minute), of)
        val read = all.edits; assertTrue("the first of them", put(read, 100, 700, one("20:30", "اخبار شب", id = a), film)); val was = saved; val n = all.n; val now = all.edits; assertTrue(now != read)
        assertFalse("the other one has not seen that", put(read, 100, 701, one("20:30", id = a))); assertEquals(was, saved); assertEquals(n, all.n); assertEquals(now, all.edits)
        assertEquals(listOf("اخبار شب", "فیلم"), all.look(100, 701).map { it.getString("label") })
        assertTrue("and now it has", put(now, 100, 702, one("20:30", id = a), film)); assertTrue("a phone from before does not say", put(null, 100, 703, one("20:30", "اخبار شب", id = a), film)); assertEquals("اخبار شب", all.look(100, 703)[0].getString("label"))
        // one comes, and one is missed: that is no change of the list
        val same = all.edits; val before = all.n; assertEquals("اخبار شب", all.comes(100, 1230)); assertEquals("off", all.look(101, 1000)[1].how()); assertTrue(all.n != before); assertEquals(same, all.edits)
        assertTrue(put(same, 101, 1001, film)); assertEquals(1, all.look(101, 1001).size)
    }

    @Test fun whyInTheLanguageOfWhoeverReadsIt() {
        fun Daily.why() = look(100, 1231)[0].getJSONObject("went").getString("why")
        all.set(100, 600, one("20:30")); val id = all.look(100, 600)[0].getString("id"); all.went(id, Daily.FAILED, Words("تلویزیون اینترنت نداشت.", "The TV had no internet."), 100, 1230, ms(100, 1230))
        for (d in listOf(all, Daily(saved) {})) { assertEquals("تلویزیون اینترنت نداشت.", d.why()); assertEquals("The TV had no internet.", Tongue.speaking(Tongue.EN) { d.why() }) }
        val old = JSONArray(saved!!).also { it.getJSONObject(0).remove("whyEn") }.toString()
        for (lang in Tongue.ALL) assertEquals("one from before was said once", "تلویزیون اینترنت نداشت.", Tongue.speaking(lang) { Daily(old) {}.why() })
        all.went(id, Daily.PLAYED, null, 100, 1231, ms(100, 1231)); assertEquals("", all.why()); assertEquals("", Daily(saved) {}.why())
    }

    @Test fun aWishAtAnotherHourTakesNoTurn() {
        all.set(100, 600, one("20:30")); val id = all.look(100, 600)[0].getString("id")
        all.went(id, Daily.PLAYED, null, 100, 1200, ms(100, 1200)); assertEquals("played", all.look(100, 1200)[0].how()); assertEquals("اخبار", all.comes(100, 1230))
        all.went(id, Daily.FAILED, Words("نیامد", "It didn’t come"), 101, 1235, ms(101, 1235)); assertNull("in its time it does", all.comes(101, 1236))
    }

    @Test fun theClockIsPutBack() {
        all.set(100, 600, one("20:30")); assertEquals("اخبار", all.comes(100, 1230))
        assertNull("the same evening by its right name", all.comes(90, 1231)); assertEquals("اخبار", all.comes(91, 1230))
        assertNull("an hour back in October", all.comes(91, 1200)); assertNull(all.comes(91, 1230)); assertEquals("اخبار", all.comes(92, 1230))
    }

    @Test fun howLongAgoItsHourWas() {
        val d = Daily(null) {}; val day = 20_000L; assertTrue(d.put(JSONArray("""[{"time":"23:50","kind":"sleep","value":"x","label":"خواب"}]"""), day, 1429, 0))
        val id = d.json(day, 1429, 0).getJSONObject(0).also { assertEquals("", it.getString("value")) }.getString("id")
        assertNull(d.since(id, day, 1429)); assertEquals(0L, d.since(id, day, 1430)); assertEquals("over midnight", 15L, d.since(id, day + 1, 5)); assertNull(d.since("x", day, 1430))
        d.went(id, Daily.PLAYED, null, day + 1, 5, 0); assertNull(d.since(id, day + 1, 6))
    }

    @Test fun nobodyIsThere() {
        var plays = true; val a = Alone(1000); fun asks(now: Long, volume: Int = 5, touched: Long = 0) = a.asks(now, volume, touched) { plays }
        assertFalse("nothing began by itself", asks(9_000)); assertFalse(a.unseen)
        a.began(100, 5); assertFalse(asks(1_099, touched = 100)); assertTrue(a.unseen); assertTrue(asks(1_100, touched = 100)); assertFalse("asked once", asks(9_000)); assertFalse(a.unseen)
        a.began(100, 5); a.somebody(); assertFalse(a.unseen); assertFalse(asks(5_000))
        a.began(100, 5); assertFalse(asks(500, volume = 6)); assertFalse("the sound was changed: somebody is there", a.unseen); assertFalse(asks(5_000, volume = 6))
        a.began(100, 5); assertFalse(asks(500, touched = 400)); assertFalse("a key on Kashi's screen", asks(5_000, touched = 400))
        plays = false; a.began(100, 5); assertFalse("it is over anyway", asks(5_000)); plays = true; assertFalse(asks(6_000))
    }

    /** One part after another by itself: it is asked some hours after the first of them, not after each. */
    @Test fun nobodyWatchesTheSeries() {
        val a = Alone(1000); fun asks(now: Long, touched: Long = 0) = a.asks(now, 5, touched) { true }
        a.wentOn(100, 5); assertFalse(asks(500)); a.wentOn(600, 5); assertFalse(asks(1_099)); a.wentOn(1_099, 5); assertTrue(asks(1_100)); assertFalse(asks(1_200))
        a.wentOn(2_000, 5); assertFalse(asks(2_500, touched = 2_400)); a.wentOn(2_900, 5); assertFalse("somebody was there: from then on", asks(3_800, touched = 2_400)); assertTrue(asks(3_900, touched = 2_400))
    }

    @Test fun whatIsNone() {
        all.set(100, 600, one("20:30")); val was = saved; val n = all.n
        for (bad in listOf(one("24:00"), one("8:30"), one("20:30", label = " "), one("20:30", kind = "vpn"), one("20:30", value = ""), one("20:30", kind = "tube", value = "UCx"), one("20:30", kind = "video", value = "short"),
            one("20:30", kind = "link", value = "file:///sdcard/x"), one("20:30", kind = "link", value = "intent:#Intent;end"), one("20:30", kind = "app", value = "a.b;reboot"), one("20:30", kind = "film", value = ""), one("20:30", days = listOf(0)),
            one("20:30", days = listOf(8)), one("20:30", days = listOf("x")), one("20:30", days = listOf(1, 2, 3, 4, 5, 6, 7, 1))))
            assertFalse("$bad", all.put(JSONArray(listOf(one("10:00", "خوب"), bad)), 100, 601, ms(100, 601)))
        assertFalse(all.put(null, 100, 601, 0)); assertFalse(all.put(JSONArray(List(13) { one("10:00") }), 100, 601, 0)); assertFalse(all.put(JSONArray(listOf(5)), 100, 601, 0))
        assertEquals(was, saved); assertEquals(n, all.n)
        all.set(100, 602, one("10:00", "عکس‌ها", "photos", "هرچه"), one("10:01", "ویدیو", "video", "dQw4w9WgXcQ"), one("10:02", "سایت", "link", "https://example.org/x"), one("10:03", "برنامه", "app", "org.example.app"), *Array(8) { one("11:00") })
        assertEquals(12, all.look(100, 602).size); assertEquals("", all.look(100, 602)[0].getString("value"))
        for (broken in listOf("{", "[1]", """[{"id":"a"}]""")) assertEquals(0, Daily(broken) {}.look(100, 600).size)
    }
}
