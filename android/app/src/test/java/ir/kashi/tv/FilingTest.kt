package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** Two places, and what can be looked at of them. */
open class TwoPlaces {
    @get:Rule val tmp = TemporaryFolder()
    protected val box by lazy { File(tmp.root.canonicalFile, "box").apply { mkdirs() } }
    protected val flash by lazy { File(tmp.root.canonicalFile, "flash").apply { mkdirs() } }
    protected fun put(root: File, path: String, text: String = path) = File(root, path).apply { parentFile!!.mkdirs(); writeText(text) }
    /** Everything in it, hidden or not. */
    protected fun all(root: File) = root.walkTopDown().filter { it.isFile }.map { it.relativeTo(root).path }.sorted().toList()
    protected fun no(f: () -> Unit): String? = try { f(); null } catch (e: No) { e.message }
}

class FilingTest : TwoPlaces() {
    @Test fun whatIsThere() {
        for (p in listOf("Coco (2017)/Coco.2017.mkv", "Coco (2017)/.nomedia", "e10.mkv", "e2.mkv", ".kashi/bin/1/x", "Android/data/x", "note")) put(box, p)
        File(box, "Alarms").mkdirs()
        val all = Filing.list(box, "")
        assertEquals("a film’s folder and an empty one are folders", listOf("Alarms 0", "Coco (2017) 1", "e2.mkv null", "e10.mkv null", "note null"), all.map { "${it.path} ${it.n}" })
        val e = all[2].json(); assertEquals("e2.mkv video 6 false", listOf("name", "kind", "size", "dir").joinToString(" ") { e.get(it).toString() }); assertTrue(e.getLong("at") > 0)
        assertEquals("folder", all[1].json().getString("kind"))
        for (p in listOf("..", "Android", ".kashi", "nothing", "note")) assertNotNull(p, no { Filing.list(box, p) })
    }

    @Test fun looksEverywhere() {
        for (p in listOf("a/b/c/عکس\u200cهای عيد ۱۴۰۴.jpg", "a/IMG 1.jpg", "عید/x.jpg", ".kashi/bin/1/عید.jpg")) put(box, p)
        assertEquals(listOf("عید", "a/b/c/عکس\u200cهای عيد ۱۴۰۴.jpg"), Filing.find(box, "عید", 9_000).first.map { it.path })
        assertEquals("other letters and digits for the same", 1, Filing.find(box, "عكسهای 1404", 9_000).first.size)
        assertEquals(listOf("a/IMG 1.jpg"), Filing.find(box, "1 img", 9_000).first.map { it.path })
        val (two, more) = Filing.find(box, "jpg", 9_000, most = 2); assertEquals(2, two.size); assertTrue(more); assertFalse(Filing.find(box, "jpg", 9_000, most = 3).second)
        assertTrue("the time was up", Filing.find(box, "jpg", 0).second)
    }

    @Test fun newFolders() {
        Filing.folder(box, "", "عید"); Filing.folder(box, "عید", "a/b"); assertTrue(File(box, "عید/a b").isDirectory)
        for (name in listOf("عید", "", "...", "/", "android", "ANDROID")) assertNotNull(name, no { Filing.folder(box, "", name) })
        assertNotNull("capitals are the same name to a flash", no { Filing.folder(box, "عید", "A B") })
        for (path in listOf("..", "nothing", "Android")) assertNotNull(path, no { Filing.folder(box, path, "x") })
    }

    @Test fun newNames() {
        put(box, "a.txt"); put(box, "b.txt"); put(box, "d/c.txt")
        assertTrue(no { Filing.rename(box, "a.txt", "b.txt") }!!.contains("b.txt")); assertNotNull(no { Filing.rename(box, "a.txt", "B.TXT") }); assertEquals("b.txt", File(box, "b.txt").readText())
        assertEquals("x y.txt", Filing.rename(box, "a.txt", "x/y.txt").name); assertEquals("not elsewhere", listOf("b.txt", "d/c.txt", "x y.txt"), all(box))
        assertEquals("B.txt", Filing.rename(box, "b.txt", "B.txt").name); assertEquals(listOf("B.txt", "d/c.txt", "x y.txt"), all(box))
        Filing.rename(box, "d", "D 2"); assertEquals("d/c.txt", File(box, "D 2/c.txt").readText())
        assertEquals("the same is nothing", "B.txt", Filing.rename(box, "B.txt", "B.txt").name)
        for (path in listOf("", ".", "..", "nothing")) assertNotNull(path, no { Filing.rename(box, path, "x") })
        assertNotNull(no { Filing.rename(box, "B.txt", ".") })
    }

    @Test fun whatIsInTheWayInBothLanguages() {
        put(box, "a.txt"); put(box, "b.txt")
        val taken = runCatching { Filing.rename(box, "a.txt", "b.txt") }.exceptionOrNull() as No
        assertTrue(taken.message, taken.message.startsWith("«\u2068b.txt\u2069» ")); assertEquals("“\u2068b.txt\u2069” is already here. Choose another name.", Tongue.speaking(Tongue.EN) { taken.message })
        assertEquals("This folder is gone", Tongue.speaking(Tongue.EN) { no { Filing.list(box, "nothing") } })
    }

    @Test fun aNameThatIsTaken() {
        put(box, "a.b.txt"); put(box, "a.b (2).TXT"); File(box, "v1.2").mkdirs()
        assertEquals("c", Filing.fresh(box, "c", false)); assertEquals("a.b (3).txt", Filing.fresh(box, "a.b.txt", false)); assertEquals("v1.2 (2)", Filing.fresh(box, "V1.2", true).lowercase())
        val long = "ف".repeat(120) + ".mkv"; put(box, long); assertTrue(Filing.fresh(box, long, false).toByteArray().size <= 250)
    }
}

class BinTest : TwoPlaces() {
    private val day = 86_400_000L
    private var now = 100 * day
    private fun bin(root: File = box) = Bin(root, { now }, 50 * day)

    @Test fun thereAndBack() {
        put(box, "Series/1/a.mkv", "abc"); put(box, "Series/1/.x", "d"); put(box, "b.txt")
        bin().put(File(box, "Series/1")); now++; bin().put(File(box, "b.txt"))
        assertEquals(listOf("Series"), Filing.list(box, "").map { it.path })
        // read again, as after a restart
        val (b, one) = bin().list(); assertEquals("b.txt", b.from); assertEquals(listOf("1", "Series/1", 4L, 100 * day), listOf(one.file.name, one.from, one.size, one.at))
        File(box, "Series").deleteRecursively(); bin().back(one); assertEquals("abc", File(box, "Series/1/a.mkv").readText())
        put(box, "b.txt", "another"); bin().back(b); assertEquals("another", File(box, "b.txt").readText()); assertEquals("b.txt", File(box, "b (2).txt").readText())
        Filing.tidy(box); assertTrue(bin().list().isEmpty()); assertFalse("no trace of it", File(box, Filing.OWN).exists())
    }

    @Test fun forGood() {
        put(box, "a/b"); put(box, "c"); bin().put(File(box, "a")); bin().put(File(box, "c"))
        bin().drop(bin().list().first { it.from == "a" }); assertEquals(listOf("c"), bin().list().map { it.from })
        assertTrue("the rest of the way may take its time", all(box).any { it.endsWith("b") }); bin().clear(); assertFalse(all(box).any { it.endsWith("b") })
        assertEquals(listOf("c"), bin().list().map { it.from })
    }

    @Test fun aWeek() {
        put(box, "a"); put(box, "b"); bin().put(File(box, "a")); now += 3 * day; bin().put(File(box, "b"))
        now += 4 * day - 1; assertFalse(bin().sweep()); now++; assertTrue(bin().sweep()); assertEquals(listOf("b"), bin().list().map { it.from })
        now = 5; assertFalse("not by a wrong clock", bin().sweep()); assertEquals(1, bin().list().size)
    }

    @Test fun thrownAwayWithAWrongClock() {
        put(box, "a"); put(box, "b"); now = 5; bin().put(File(box, "a")); now = 900 * day; bin().put(File(box, "b"))
        now = 100 * day; assertFalse("the week begins with the right one", bin().sweep()); assertEquals(setOf(now), bin().list().map { it.at }.toSet())
        now += 7 * day; assertTrue(bin().sweep()); assertTrue(bin().list().isEmpty())
    }

    @Test fun aNoteThatLies() {
        for ((i, note) in listOf("""{"from":"../../outside/a"}""", """{"from":"Android/data/a"}""", "broken", null).withIndex()) {
            put(flash, ".kashi/bin/$i/a", "x"); if (note != null) put(flash, ".kashi/bin/$i.json", note)
        }
        put(flash, ".kashi/bin/9.json", "{}"); File(flash, ".kashi/bin/8").mkdirs(); now = 100 * day; bin(flash).sweep()
        for (i in bin(flash).list()) bin(flash).back(i)
        Filing.tidy(flash); assertEquals("all at the top, and no half ones left", listOf("a", "a (2)", "a (3)", "a (4)"), all(flash)); assertEquals(listOf("flash"), tmp.root.list()!!.toList())
    }
}

class MoveTest : TwoPlaces() {
    private var free = 1_000_000L
    private val gone = ArrayList<String>()
    private fun move(vararg paths: String, into: String = "", copy: Boolean = false, to: File = flash, most: Long = Long.MAX_VALUE) = Move(paths.map { File(box, it) }, File(to, into), copy, to == box, File(to, ".kashi/parts/1"), "F1",
        { if (it > free) Words("جا نیست", "No room") else null }, { it <= most }, { Words("نشد", "It didn’t work") }, { a, b -> gone += "${a.name} > ${b.relativeTo(to).path}" })
    private fun Move.end() = apply { run() }.also { assertTrue(it.over); Filing.tidy(flash); Filing.tidy(box); assertTrue("nothing is left over", all(box).plus(all(flash)).none { p -> p.startsWith(".kashi") }) }.said

    @Test fun withinAPlace() {
        put(box, "a/x"); put(box, "b"); put(box, "to/b", "another")
        assertEquals("", move("a", "b", into = "to", to = box).end())
        assertEquals(listOf("to/a/x", "to/b", "to/b (2)"), all(box)); assertEquals("another", File(box, "to/b").readText()); assertEquals(listOf("a > to/a", "b > to/b (2)"), gone)
    }

    @Test fun toAnotherPlace() {
        val big = "0123456789".repeat(300_000)
        free = 9_000_000; put(box, "Series/1.mkv", big); put(box, "Series/.nomedia", ""); put(box, "Series/a: b?.txt", "q"); File(box, "Series/empty").mkdirs(); File(box, "Series/1.mkv").setLastModified(1_700_000_000_000)
        val m = move("Series"); assertEquals("", m.end())
        assertTrue("moved with all that is in it", all(box).isEmpty() && !File(box, "Series").exists())
        assertEquals(listOf("Series/.nomedia", "Series/1.mkv", "Series/a b.txt"), all(flash)); assertTrue(File(flash, "Series/empty").isDirectory)
        assertEquals(big, File(flash, "Series/1.mkv").readText()); assertEquals(1_700_000_000_000, File(flash, "Series/1.mkv").lastModified())
        assertEquals(3_000_001L, m.json.getLong("done")); assertEquals(3_000_001L, m.json.getLong("total")); assertEquals("F1", m.json.getString("to"))
    }

    @Test fun aCopy() {
        put(box, "a"); put(flash, "a", "another")
        assertEquals("", move("a", copy = true).end()); assertEquals(listOf("a"), all(box)); assertEquals("a", File(flash, "a (2)").readText()); assertEquals("another", File(flash, "a").readText())
        assertEquals("beside itself", "", move("a", copy = true, to = box).end()); assertEquals(listOf("a", "a (2)"), all(box)); assertTrue("the first has not moved", gone.isEmpty())
    }

    @Test fun whatCannotBe() {
        put(box, "a/1", "xx"); put(box, "a/2", "xxxx")
        free = 5; val m = move("a"); assertEquals("جا نیست", m.end()); assertEquals(0, m.begun.count)
        free = 6; assertTrue(move("a", most = 3).end().contains("2"))
        assertTrue(all(flash).isEmpty()); assertEquals(2, all(box).size); assertEquals("", move("a").end())
    }

    @Test fun stopped() {
        put(box, "a"); put(box, "b")
        assertEquals("", move("a", "b").apply { stop() }.end()); assertEquals(listOf("a", "b"), all(box)); assertTrue(all(flash).isEmpty())
    }

    @Test fun theFlashIsPulledOut() {
        put(box, "a", "xx"); put(box, "b")
        // gone once it was asked for its room
        val m = Move(listOf(File(box, "a"), File(box, "b")), flash, false, false, File(flash, ".kashi/parts/1"), "F1", { flash.deleteRecursively(); flash.writeText("no folder"); null }, { true }, { Words("فلش جدا شد", "It was pulled out") }, { _, _ -> })
        m.run(); assertEquals("فلش جدا شد", m.said); assertEquals("each phone in its own language", "It was pulled out", Tongue.speaking(Tongue.EN) { m.json.getString("said") }); assertEquals("the first ones are where they were", listOf("a", "b"), all(box))
    }

    @Test fun whatIsBusy() {
        for (p in listOf("a/b/c", "x/y")) put(box, p)
        val m = move("a/b", into = "", to = box)
        for (p in listOf("a", "a/b", "a/b/c")) assertTrue(p, m.has(File(box, p))); assertFalse(m.has(File(box, "x"))); assertFalse(m.has(File(box, "a/bc")))
        m.run(); assertFalse("it is over", m.has(File(box, "a")))
    }
}

class IncomingTest : TwoPlaces() {
    private fun begin(path: String = "عید", name: String = "a.pdf", size: Long = 6) = Incoming.begin(box, Incoming.key(path, name, size), path, name, size)

    @Test fun inPieces() {
        File(box, "عید").mkdirs(); val f = begin()
        f.piece(0, "abc".toByteArray()); f.piece(0, "abc".toByteArray()); f.piece(5, "x".toByteArray()); assertEquals("only what comes next", 3, f.got)
        assertTrue("not seen before it is whole", Filing.list(box, "عید").isEmpty()); assertNotNull("more than was said", no { f.piece(3, "defg".toByteArray()) })
        f.piece(3, "def".toByteArray()); assertTrue(f.whole); f.piece(3, "def".toByteArray()); assertEquals("asked once more", 6, f.got)
        begin().piece(0, "123456".toByteArray()); Filing.tidy(box); assertEquals(listOf("عید/a (2).pdf", "عید/a.pdf"), all(box)); assertEquals("abcdef", File(box, "عید/a.pdf").readText())
    }

    @Test fun afterARestart() {
        val size = 10L * 1024 * 1024; begin(size = size).piece(0, ByteArray(6 * 1024 * 1024))
        val f = Incoming.open(box, Incoming.key("عید", "a.pdf", size))!!; assertEquals("the last piece may not have reached the disk", 2L * 1024 * 1024, f.got)
        f.piece(f.got, ByteArray(4 * 1024 * 1024)); f.piece(f.got, ByteArray(4 * 1024 * 1024)); assertEquals("its folder went meanwhile", size, File(box, "عید/a.pdf").length())
        for (key in listOf("../../x", "0123456789abcdef", "")) assertNull(Incoming.open(box, key))
    }

    @Test fun forgotten() {
        val day = 86_400_000L; val now = System.currentTimeMillis(); val f = begin(); f.piece(0, "abc".toByteArray())
        Incoming.sweep(box, now + 6 * day, 1); assertEquals(2, all(box).size); Incoming.sweep(box, 5, 10); assertEquals("not by a wrong clock", 2, all(box).size)
        Incoming.sweep(box, now + 8 * day, 1); assertTrue(all(box).isEmpty())
        f.piece(3, "def".toByteArray()); assertEquals("from its beginning then", 0, f.got)
    }
}
