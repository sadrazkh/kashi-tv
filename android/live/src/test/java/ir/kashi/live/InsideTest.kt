package ir.kashi.live

import android.media.session.PlaybackState
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest

/** What of kashi-live is held on to from outside is still as it was: the first to fail when a newer one is taken. */
class InsideTest {
    private fun source(name: String) = File("../../live/app/src/main/java/ir/kashi/live/$name").readText().replace("\r", "")
    private fun String.part(from: String, to: String): String { assertTrue(from, from in this); return substring(indexOf(from)).substringBefore(to) }

    @Test fun everyPrivateNameIsThere() {
        assertEquals("changed in kashi-live, see Inside.kt", emptyList<String>(), Inside.missing())
        assertEquals(8, Inside.perPage)
    }

    @Test fun theGroupsAreTheTVsOwn() {
        val own = Regex("\"([^\"]*)\" to liveText\\(\"([^\"]*)\", \"([^\"]*)\"\\)").findAll(source("BrowseScreen.kt").part("private val filters = listOf(", "\n    )"))
            .map { it.groupValues[1] to Words(it.groupValues[2], it.groupValues[3]) }.toList()
        assertTrue("none found", own.size > 10)
        assertEquals(own, Lists.GROUPS)
        // one by languages stands in the same menu, and is as lasting as any other: a place in it stays one
        assertTrue(ChannelGroups.matches(Lists.FAMILY, channel("a")) && !ChannelGroups.matches(Lists.FAMILY, Channel("b", "", "", "US", "eng", "news")))
        assertEquals("lists of its own that are none of these", ChannelGroups.availability.keys + ChannelGroups.sourceFilters.keys - Lists.FAMILY, Lists.ANEW)
    }

    /** Kashi's language is told to it by its own preference, and then by what its own choice of a language does (Phone.speak). */
    @Test fun itsLanguageIsStillKeptThere() {
        val s = source("LiveLanguage.kt")
        assertTrue("getSharedPreferences(\"${Phone.LANGUAGE_FILE}\"," in s); assertTrue("getString(\"${Phone.LANGUAGE}\", \"${Words.FA}\")" in s)
        assertTrue("\"${Words.EN}\" -> true" in s)
        for (step in listOf("load(activity)", "RecordService.updateLanguage?.invoke()", "activity.recreate()")) assertTrue(step, step in s.part("fun choose(", "setNegativeButton"))
    }

    @Test fun aPhoneIsAnsweredInItsOwnLanguage() {
        val both = channel("a", "شبکه‌ی الف"); val nameless = Channel("b", "", "ب", "IR", "fas", "news")
        assertEquals("شبکه‌ی الف", Lists.json(both, false, emptyList(), 1).getString("name")); assertEquals("Name a", Lists.json(both, false, emptyList(), 1, lang = "en").getString("name"))
        assertEquals("ب", Lists.named(nameless, "en")); assertEquals("Name c", Lists.named(channel("c"), "fa"))
        assertTrue("changed in kashi-live, see Lists.named", "if (LiveLanguage.english) name.ifBlank { fa } else fa.ifBlank { name }" in source("LiveLanguage.kt"))
        val w = Lists.GROUPS.toMap().getValue("favorites")
        assertEquals("Favorites", w.said("en")); assertEquals("علاقه‌مندی‌ها", w.said("fa")); assertEquals("a phone that says none", "علاقه‌مندی‌ها", w.said(""))
    }

    @Test fun theNoteOfANewerFileIsWhereItWas() {
        for (f in listOf("Catalog.kt", "SatelliteList.kt")) assertTrue(f, "getSharedPreferences(\"${Lists.NEWER}\", 0)" in source(f))
    }

    /** Lists.rows does what this does, and a place in the one is a place in the other. Changed? Bring Lists.rows after it, then this number. */
    @Test fun theOrderOfTheListIsStillThis() {
        val own = source("MainActivity.kt").part("private fun rows(", "\n    }\n").filterNot { it.isWhitespace() }
        val print = MessageDigest.getInstance("SHA-256").digest(own.toByteArray()).joinToString("") { "%02x".format(it) }.take(16)
        assertEquals("MainActivity.rows is another one now: see Lists.rows", ROWS, print)
    }

    private fun channel(id: String, fa: String = "", country: String = "IR") = Channel(id, "Name $id", fa, country, "fas", "news")

    @Test fun aChannelIsFoundByItsPlace() {
        val all = List(1000) { channel("c$it") }; var asked = 0
        fun find(id: String) = Lists.find(id) { from, n -> asked++; all.drop(from).take(n) }
        assertEquals(0, find("c0")); assertEquals(239, find("c239")); assertEquals(240, find("c240")); assertEquals(999, find("c999")); assertNull(find("x"))
        asked = 0; assertEquals(7, find("c7")); assertEquals(1, asked)
        assertNull(Lists.find("x") { _, _ -> emptyList() })
    }

    @Test fun aChannelAsThePhoneGetsIt() {
        val on = listOf(Programme("الف", 100, 200), Programme("ب", 200, 300), Programme("پ", 300, 400))
        val o = Lists.json(channel("BBCPersian.uk", "بی‌بی‌سی فارسی", "UK"), true, on, 200)
        assertEquals("BBCPersian.uk", o.getString("id")); assertEquals("بی‌بی‌سی فارسی", o.getString("name")); assertEquals("GB", o.getString("country")); assertTrue(o.getBoolean("fav"))
        assertEquals("ب", o.getJSONObject("now").getString("title")); assertEquals(300, o.getJSONObject("now").getLong("end")); assertEquals("پ", o.getJSONObject("next").getString("title"))
        val none = Lists.json(channel("a"), false, emptyList(), 200)
        assertEquals("Name a", none.getString("name")); assertEquals(JSONObject.NULL, none.get("now")); assertEquals(JSONObject.NULL, none.get("next"))
        // the guide has a gap
        val later = Lists.json(channel("a"), false, on, 50); assertTrue(later.isNull("now")); assertEquals("الف", later.getJSONObject("next").getString("title"))
        // found by the name of what it will show
        assertTrue(o.isNull("found")); assertEquals("پ", Lists.json(channel("a"), false, on, 150, on[2]).getJSONObject("found").getString("title"))
    }

    @Test fun aCountryIsWrittenBothWays() {
        assertEquals("GB", Lists.outward("UK")); assertEquals("IR", Lists.outward("IR"))
        val here = listOf("IR", "UK")
        assertEquals("country:UK", Lists.written("country:GB", here)); assertEquals("country:UK", Lists.written("country:UK", here)); assertEquals("country:IR", Lists.written("country:ir", here))
        assertEquals("country:GB", Lists.written("country:GB", listOf("GB"))); assertEquals("fas", Lists.written("fas", here)); assertEquals("", Lists.written("", here))
    }

    @Test fun theWordsAreAsItsFieldTakesThem() {
        assertEquals("بی بی سی", Lists.words("  بی بی سی \n")); assertEquals(96, Lists.words("x".repeat(200)).length); assertEquals(95, Lists.words("x".repeat(95) + " yy").length)
    }

    @Test fun theNameOfAProgrammeIsLookedForToo() {
        fun title(words: String) = Lists.isTitle(ProgrammeQuery.parse(words), words)
        assertTrue(title("پایتخت")); assertTrue(title("بی بی سی")); assertTrue(title("فوتبال"))
        for (w in listOf("فوتبال الان", "فیلم امشب", "ab", "فارسی", " ")) assertTrue(w, !title(w))
    }

    @Test fun whatIsOnInTheContractsWords() {
        assertEquals(listOf("playing", "paused", "stopped", "loading", "loading"), listOf(PlaybackState.STATE_PLAYING, PlaybackState.STATE_PAUSED, PlaybackState.STATE_ERROR, PlaybackState.STATE_BUFFERING, null).map(Phone::state))
    }

    private companion object { const val ROWS = "6aa04b52b31c700f" }
}
