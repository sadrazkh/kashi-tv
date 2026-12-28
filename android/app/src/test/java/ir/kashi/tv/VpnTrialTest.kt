package ir.kashi.tv

import ir.kashi.tv.Trials.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VpnTrialTest {
    private var disk: String? = null
    private val trials = Trials(null) { disk = it }
    private fun choose(id: String, was: String, fine: Boolean = true, now: Long = 0) = trials.begin(id, was, fine, false, now)
    private fun next(chosen: String, through: Boolean = false, failed: Boolean = false, now: Long = 1_000) = trials.next(chosen, through, failed, now)

    @Test fun whatSomethingGoesThroughStays() {
        choose("new", "old")
        assertEquals("the way back is written down first", "old", disk)
        assertEquals(Step.WAIT, next("new", now = 29_999))
        assertEquals(Step.PROVED, next("new", through = true, now = 29_999))
        trials.over(); assertNull(disk); assertNull(trials.on); assertEquals(Step.LEFT, next("new"))
    }

    @Test fun whatIsSilentForHalfAMinuteIsLeftForTheOneBefore() {
        val t = choose("new", "old", now = 5_000)
        assertEquals(30_000L, t.left(5_000)); assertEquals(1L, t.left(34_999)); assertEquals(0L, t.left(90_000))
        assertEquals(Step.WAIT, next("new", now = 34_999))
        assertEquals(Step.BACK, next("new", now = 35_000)); assertEquals("old", trials.on?.back)
    }

    @Test fun aConnectionThatGaveUpIsNotWaitedFor() {
        choose("new", "old"); assertEquals(Step.BACK, next("new", failed = true))
    }

    @Test fun withNothingThatWorkedBeforeItStays() {
        assertNull(choose("first", "").back); assertEquals(Step.STAY, next("first", now = 30_000)); trials.over()
        assertNull("the one before was dead too", choose("new", "dead", fine = false).back); assertNull(disk); assertEquals(Step.STAY, next("new", failed = true)); trials.over()
        assertNull("the same once more", choose("old", "old").back)
    }

    @Test fun aSecondChoiceGoesBackToTheLastThatWorked() {
        choose("a", "old"); choose("b", "a", now = 10_000)
        assertEquals("old", disk); assertEquals(Step.LEFT, next("a")); assertEquals(Step.WAIT, next("b", now = 39_999)); assertEquals(Step.BACK, next("b", now = 40_000))
        // and to that very one: it has nothing behind it
        assertNull(choose("old", "b", now = 41_000).back); assertNull(disk)
        // nothing worked before the first: what was only on trial is no way back
        trials.over(); choose("a", "dead", fine = false); assertNull(choose("b", "a").back)
    }

    @Test fun aChoiceMadeOnTheTvItselfEndsIt() { choose("new", "old"); assertEquals(Step.LEFT, next("other", through = true)) }

    @Test fun afterAPowerCutTheWayBackIsKnown() {
        choose("new", "old")
        val again = Trials(disk) { disk = it }
        assertEquals("old", again.kept); assertNull(again.on); again.over(); assertNull(again.kept); assertNull(disk)
    }

    @Test fun aTvThatNobodyWatchesIsNotTakenForACutLine() {
        assertNull(Trials.works(null, null, false)); assertEquals(true, Trials.works(null, true, false))
        assertNull("no app sent anything", Trials.works(null, false, false)); assertEquals(true, Trials.works(true, false, false))
        assertEquals("what goes in does not come back", false, Trials.works(true, false, true))
        assertEquals(false, Trials.works(false, true, false)); assertEquals(false, Trials.works(false, null, false))
    }

    // ---- what may leave the box

    private val fi = "🇫🇮"; private val de = "🇩🇪"
    private fun shown(name: String, address: String = "203.0.113.7") = Discreet.server(name, address, 3).let { "${it.name}/${it.country}" }

    @Test fun aNameStaysAndItsFlagBecomesACountry() {
        assertEquals("آلمان ۲/DE", shown("$de آلمان ۲"))
        assertEquals("Helsinki fast/FI", shown("Helsinki $fi fast"))
        assertEquals("هلند (سریع)/", shown("هلند (سریع)"))
        assertEquals("نیم‌فاصله/", shown("نیم‌فاصله"))
        assertEquals("Germany-Frankfurt-Premium-01/", shown("Germany-Frankfurt-Premium-01"))
        assertEquals("12.5GB v2.5/", shown("12.5GB v2.5"))
    }

    @Test fun anAddressIsNoName() {
        for (n in listOf("203.0.113.7", "203.0.113.7:443", "vpn.example.com", "a.vpn.example.com:8443", "[2001:db8::7]:443", "2001:db8:0:1:2:3:4:7", "", " - ", "user:pass@vpn.example.com",
            "6ba7b810-9dad-11d1-80b4-00c04fd430c8", "vless://6ba7b810-9dad-11d1-80b4-00c04fd430c8@vpn.example.com:443?type=ws#x", "irnetfree://import/abc")) assertEquals(n, "سرور ۳/", shown(n))
        assertEquals("سرور ۳/FI", shown("$fi 203.0.113.7")); assertEquals("سرور ۳/FI", shown(fi))
        assertEquals("a host of one word", "سرور ۳/", shown("MyServer", "myserver"))
        assertEquals("آلمان/DE", shown("$de آلمان | 203.0.113.7:8443")); assertEquals("آلمان/", shown("آلمان (vpn.example.com)")); assertEquals("آلمان/", shown("آلمان:8443"))
        assertEquals("اشتراک ۲", Discreet.sub("panel.example.com", 2)); assertEquals("خانه", Discreet.sub("خانه", 2)); assertEquals("خانه", Discreet.sub("خانه https://panel.example.com/sub/abc?t=1", 2))
        assertEquals("$de آلمان", Discreet.label("$de آلمان 203.0.113.7", "203.0.113.7", 0)); assertEquals("سرور ۱", Discreet.label("203.0.113.7", "", 0))
    }

    @Test fun aMessageSaysNothingOfWhereItWent() {
        val said = Discreet.text("dial tcp 203.0.113.7:11080: connect to vpn.example.com port 443 failed, socks://u:p@203.0.113.7:1 key AbCdEf0123456789AbCdEf0123456789 (via https://a.example.com/x)")
        for (no in listOf("203", "11080", "443", "example", "socks", "://", "AbCdEf", "u:p")) assertFalse("$no in: $said", said.contains(no))
        assertTrue(said, said.startsWith("dial tcp") && said.contains("connect to") && said.contains("failed"))
        assertEquals("", Discreet.text("")); assertEquals("وصل نشد", Discreet.text("وصل نشد"))
    }
}

class OwnTest {
    private var disk: String? = null
    private fun own() = Own(disk) { disk = it }

    @Test fun whatTheFamilySaysOfItsServersStays() {
        own().run { star("a", true); star("b", true); star("a", false); name("a", "خانه"); last = "b"; self = true }
        val o = own(); assertEquals(setOf("b"), o.stars()); assertTrue(o.isStar("b")); assertEquals("خانه", o.name("a")); assertEquals("b", o.last); assertTrue(o.self)
        o.name("a", ""); assertNull(own().name("a"))
    }

    @Test fun whatIsGoneIsForgotten() {
        own().run { star("a", true); star("b", true); name("b", "ب"); name("sub", "اشتراک") }
        own().only(setOf("a", "sub")); val o = own(); assertEquals(setOf("a"), o.stars()); assertNull(o.name("b")); assertEquals("اشتراک", o.name("sub"))
        val before = disk; own().only(setOf("a", "sub")); assertTrue("nothing to write", before === disk)
    }

    @Test fun aBrokenNoteIsAnEmptyOne() { disk = "{oh"; assertTrue(own().stars().isEmpty()); assertFalse(own().self) }
}

class RestlessTest {
    private val r = Restless(); private var now = 0L
    private fun wait(works: Boolean): Int { var n = 0; while (true) { now += 30_000; n++; if (r.next(works, now)) return n } }

    @Test fun oneBadMinuteIsNoReason() {
        assertFalse(r.next(false, 1)); assertFalse(r.next(false, 2)); assertFalse(r.next(true, 3))
        assertFalse(r.next(false, 4)); assertFalse(r.next(false, 5)); assertTrue(r.next(false, 6))
    }

    @Test fun whereNothingIsFoundItLooksMoreAndMoreSeldom() {
        assertEquals(listOf(3, 10, 20, 40, 60, 60), List(6) { wait(false) }); assertEquals(6, r.tries)
        r.next(true, now); assertEquals(0, r.tries); assertEquals(3, wait(false))
    }
}
