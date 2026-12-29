package ir.kashi.tv

import org.json.JSONObject
import java.io.File
import java.security.SecureRandom

/**
 * What was thrown away in one place, for a week. It lies there itself, hidden: to throw away is to rename, however large the thing is.
 * Each has a folder by its id with the thing in it, and beside that a note of where it was: a flash takes both along.
 */
class Bin(private val root: File, private val clock: () -> Long, private val sane: Long) {
    class Item(val id: String, val file: File, val from: String, val at: Long, val size: Long)

    private val dir = File(root, "${Filing.OWN}/bin")
    /** On its way out for good: that may take a while, and goes on after a power cut. */
    private val gone = File(root, "${Filing.OWN}/gone")
    private fun note(id: String) = File(dir, "$id.json")

    /** The newest first. */
    fun list(): List<Item> = dir.listFiles().orEmpty().filter { it.isDirectory }.mapNotNull { d ->
        val f = d.listFiles()?.firstOrNull() ?: return@mapNotNull null
        val o = runCatching { JSONObject(note(d.name).readText()) }.getOrDefault(JSONObject())
        Item(d.name, f, o.optString("from", f.name), o.optLong("at"), o.optLong("size"))
    }.sortedByDescending { it.at }

    fun put(f: File) {
        val id = ByteArray(6).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }; val d = File(dir, id)
        if (!d.mkdirs()) throw No(NOT)
        // before it goes; without a note, on a disk that is full, it is still in the bin, and comes back to the top
        runCatching { write(id, Folder.pathOf(root, f), clock(), Filing.size(f)) }
        val was = f.parentFile!!
        if (!f.renameTo(File(d, f.name))) { d.delete(); note(id).delete(); throw No(NOT) }
        Filing.settle(d); Filing.settle(was)
    }
    private fun write(id: String, from: String, at: Long, size: Long) = note(id).writeText(JSONObject().put("from", from).put("at", at).put("size", size).toString())

    /** Where it was, or at the top when the note leads nowhere. */
    fun back(i: Item) {
        // the note is a file on a flash: what it says is held to the same bounds as what a phone says
        val was = Folder.inside(root, i.from.substringBeforeLast('/', ""))?.takeIf { it.isDirectory || it.mkdirs() } ?: root
        if (!i.file.renameTo(File(was, Filing.fresh(was, i.file.name, i.file.isDirectory)))) throw No(Words("برنگشت. شاید این حافظه پر است.", "It couldn't be restored. This storage may be full."))
        Filing.settle(was)
        File(dir, i.id).delete(); note(i.id).delete()
    }

    /** For good. It is out of the bin at once; clear() makes the room. */
    fun drop(i: Item) {
        gone.mkdirs()
        val d = File(dir, i.id)
        if (!d.renameTo(File(gone, i.id)) && !d.deleteRecursively()) throw No(Words("پاک نشد. شاید این حافظه نمی‌گذارد.", "It was not deleted. This storage may not allow it."))
        note(i.id).delete()
    }
    fun clear() { gone.deleteRecursively() }

    /** What has been here for a week goes. True: something did. Not while the clock is not right. */
    fun sweep(): Boolean {
        val now = clock()
        if (now < sane) return false
        val all = list()
        // thrown away while the box had no right clock, or one that ran ahead: the week begins now
        for (i in all) if (i.at !in sane..now) runCatching { write(i.id, i.from, now, i.size) }
        // what a power cut left without the other half
        dir.listFiles().orEmpty().filter { f -> all.none { it.id == f.name.removeSuffix(".json") } }.forEach { it.delete() }
        val old = all.filter { it.at in sane..now && it.at + WEEK <= now }
        for (i in old) runCatching { drop(i) }
        return old.isNotEmpty()
    }

    companion object {
        const val WEEK = 7 * 86_400_000L
        private val NOT = Words("به سطل نرفت. شاید این حافظه پر است، یا نمی‌گذارد.", "It didn't go to the bin. This storage may be full, or may not allow it.")
    }
}
