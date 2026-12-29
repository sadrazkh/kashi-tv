package ir.kashi.tv

import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch

/**
 * One move or copy, into the folder [into]. Within a place a move is a rename. All else is copied under a hidden name, looked at,
 * renamed, and only then does the original go: whatever happens in between, it is still there.
 * [parts]: the hidden folder of the place it goes to. [fits], [takes]: what is in the way of that much more there, and of one file as large as that.
 */
class Move(private val files: List<File>, private val into: File, val copy: Boolean, private val here: Boolean, private val parts: File, private val to: String,
           private val fits: (Long) -> Words?, private val takes: (Long) -> Boolean, private val why: (Exception) -> Words, private val moved: (File, File) -> Unit) {
    @Volatile private var name = files.first().name
    @Volatile private var done = 0L
    @Volatile private var total = 0L
    /** Why it did not come to its end; read by each phone in its own language. */
    @Volatile private var trouble: Words? = null
    val said: String get() = trouble?.toString() ?: ""
    @Volatile var over = false; private set
    @Volatile private var stopped = false
    /** It is known whether it can be done at all; of a rename, that it is. */
    val begun = CountDownLatch(1)

    val json: JSONObject get() = JSONObject().put("copy", copy).put("name", name).put("done", done).put("total", total).put("to", to).put("said", said)
    fun stop() { stopped = true }
    /** This, or something in it or around it, is being moved. */
    fun has(f: File) = !over && (files + into).any { it == f || it.path.startsWith(f.path + "/") || (it != into && f.path.startsWith(it.path + "/")) }

    private class Stopped : IOException()
    private fun go() { if (stopped) throw Stopped() }

    fun run() {
        try { if (here && !copy) rename() else carry() }
        catch (e: Stopped) { }
        catch (e: Exception) { trouble = (e as? No)?.why ?: why(e) }
        finally { parts.deleteRecursively(); over = true; begun.countDown() }
    }

    private fun rename() {
        for (f in files) {
            go(); name = f.name
            val new = File(into, Filing.fresh(into, f.name, f.isDirectory))
            if (!f.renameTo(new)) throw No { tx("${Filing.quoted(f.name)} جابه‌جا نشد. سر جای خودش است.", "${Filing.quoted(f.name)} was not moved. It is where it was.") }
            moved(f, new)
        }
        Filing.settle(into)
    }

    private fun carry() {
        val all = files.map { f -> Filing.all(f).also { go() } }
        val sizes = all.flatten().filter { it.isFile }.map { it to it.length() }
        sizes.firstOrNull { !takes(it.second) }?.let { throw No { tx("${Filing.quoted(it.first.name)} از ۴ گیگ بزرگ‌تر است و این فلش نمی‌گیردش.", "${Filing.quoted(it.first.name)} is over 4 GB, too large for this USB drive.") } }
        total = sizes.sumOf { it.second }
        fits(total)?.let { throw No(it) }
        if (!parts.mkdirs()) throw IOException("no ${parts.path}")
        begun.countDown()
        for ((i, f) in files.withIndex()) {
            val part = File(parts, "$i"); val was = all[i].associateWith { it.lastModified() }
            copy(all[i], part)
            val new = File(into, Filing.fresh(into, fitting(f.name), f.isDirectory))
            if (!part.renameTo(new)) throw IOException("no ${new.path}")
            Filing.settle(into); Filing.settle(parts)
            if (copy) continue
            // what was written to meanwhile stays, and the folders it is in
            for (g in all[i].asReversed()) if (g.isDirectory || g.lastModified() == was[g]) g.delete()
            if (f.exists()) throw No { tx("${Filing.quoted(f.name)} کپی شد، ولی اولی پاک نشد.", "${Filing.quoted(f.name)} was copied, but the original was not deleted.") }
            moved(f, new)
        }
    }

    private fun copy(all: List<File>, part: File) {
        val new = HashMap<File, File>()
        for (g in all) {
            go()
            val n = new[g.parentFile]?.let { d -> File(d, fitting(g.name)).let { if (it.exists()) File(d, Filing.fresh(d, it.name, g.isDirectory)) else it } } ?: part
            new[g] = n; name = g.name
            if (g.isDirectory) { if (!n.mkdir()) throw IOException("no ${n.path}") } else bytes(g, n)
        }
        for (d in new.values) if (d.isDirectory) Filing.settle(d)
    }

    private fun bytes(from: File, to: File) {
        val size = from.length(); val b = ByteArray(1 shl 20)
        from.inputStream().use { i -> FileOutputStream(to).use { o ->
            var wet = 0
            while (true) {
                go()
                val n = i.read(b); if (n < 0) break
                o.write(b, 0, n); done += n; wet += n
                if (wet > SYNC) { o.fd.sync(); wet = 0 }     // else it runs ahead of what is on the disk, and stands still at the end
            }
            o.fd.sync()
        } }
        if (to.length() != size || from.length() != size) throw No { tx("${Filing.quoted(from.name)} کامل نرسید. دوباره بزن.", "${Filing.quoted(from.name)} didn't arrive whole. Try again.") }
        to.setLastModified(from.lastModified())
    }

    /** A flash knows fewer letters than the box. */
    private fun fitting(name: String) = if (name.any { it in "\\:*?\"<>|" || it < ' ' }) Names.safe(name) else name

    private companion object { const val SYNC = 32 shl 20 }
}
