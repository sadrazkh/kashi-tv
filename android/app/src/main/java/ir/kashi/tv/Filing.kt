package ir.kashi.tv

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption
import java.util.Locale

/** What is in the way, for the one who asked: read in the language of whoever reads it. */
class No(val why: Words) : IOException() {
    /** With a name or a number in it. */
    constructor(say: () -> String) : this(Names.both(say))
    /** Said at once, to the one it is made for. */
    constructor(text: String) : this(Words(text, text))
    override val message: String get() = why.toString()
}

/** The files of one place as they are, new folders and new names. [path] as in Folder: from the place's own top, and never outside it. */
object Filing {
    /** Kashi's own folder at the top of a place, hidden: what was thrown away there, and what is not whole yet. It goes with the last of them (tidy). */
    const val OWN = ".kashi"

    /** [n]: how many things are in a folder; null: a file, or it was not looked at. */
    class Entry(val file: File, val path: String, val n: Int?) {
        fun json(): JSONObject = JSONObject().put("name", file.name).put("path", path).put("dir", file.isDirectory).put("kind", if (file.isDirectory) Names.FOLDER else Names.kind(file.name))
            .put("size", if (file.isDirectory) 0 else file.length()).put("at", file.lastModified()).put("n", n ?: JSONObject.NULL)
    }
    private fun entry(root: File, f: File, look: Boolean = true) = Entry(f, Folder.pathOf(root, f), if (look && f.isDirectory) f.list()?.count { Folder.shows(File(it)) } else null)

    /** Everything a person may see, a film's own folder as the folder it is. */
    fun list(root: File, path: String): List<Entry> {
        val all = folderAt(root, path).listFiles()?.filter(Folder::shows) ?: throw No(SHUT)
        val end = System.nanoTime() + 3_000_000_000          // each folder is a wait for a slow flash
        return all.sortedWith(BY_NAME).map { entry(root, it, System.nanoTime() < end) }
    }
    private val BY_NAME = compareBy<File> { !it.isDirectory }.thenBy(Names.ORDER) { it.name }

    /** Those with all the words of [q] in their names, the nearest to the top first; true: there may be more of them. */
    fun find(root: File, q: String, ms: Long, most: Int = 100): Pair<List<Entry>, Boolean> {
        val words = fold(q).split(' ').filter { it.isNotEmpty() }
        val found = ArrayList<Entry>(); val folders = ArrayDeque(listOf(root.canonicalFile)); val end = System.nanoTime() + ms * 1_000_000
        while (folders.isNotEmpty()) for (f in folders.removeFirst().listFiles().orEmpty().filter(Folder::shows).sortedWith(BY_NAME)) {
            if (System.nanoTime() > end) return found to true
            if (fold(f.name).let { n -> words.all { it in n } }) { if (found.size == most) return found to true; found += entry(root, f) }
            if (f.isDirectory) folders += f
        }
        return found to false
    }
    /** The Arabic keyboard's letters and any digits are the same to a person. */
    private fun fold(s: String) = s.lowercase(Locale.ROOT).map { when (it) { 'ي', 'ى' -> 'ی'; 'ك' -> 'ک'; else -> if (it.isDigit()) '0' + Character.getNumericValue(it) else it } }.filter { it != '\u200c' }.joinToString("") // fa

    fun folder(root: File, path: String, name: String) {
        val dir = folderAt(root, path); val called = Names.safe(name, "")
        free(dir, called)
        if (!File(dir, called).mkdir()) throw No(NOT_HERE)
    }

    /** What it is called then. */
    fun rename(root: File, path: String, name: String): File {
        val f = at(root, path); val dir = f.parentFile!!; val called = Names.safe(name, "")
        if (called == f.name) return f
        free(dir, called, f)
        val to = File(dir, called)
        // to most disks "a" and "A" are the same name, and to go from the one to the other is nothing: by way of a third
        val from = if (called.equals(f.name, true)) File(dir, fresh(dir, called, f.isDirectory)).also { if (!f.renameTo(it)) throw No(NOT_HERE) } else f
        if (!from.renameTo(to)) { if (from != f) from.renameTo(f); throw No(NOT_HERE) }
        return to
    }

    /** What is to be moved, renamed or thrown away: never the top of the place. */
    fun at(root: File, path: String): File = (Folder.find(root, path) ?: throw No(Folder.GONE)).also { if (it == root.canonicalFile) throw No(Words("خود این حافظه را نمی‌شود", "This can't be done to the storage itself")) }
    fun folderAt(root: File, path: String): File = Folder.find(root, path)?.takeIf { it.isDirectory } ?: throw No(Words("این پوشه دیگر نیست", "This folder is gone"))

    private fun free(dir: File, name: String, but: File? = null) {
        if (name.isEmpty()) throw No(Words("این اسم نمی‌شود. با حرف یا عدد بنویس.", "This name won't do. Use letters or numbers."))
        if (!Folder.shows(File(name))) throw No(Words("این اسم مال خود تلویزیون است. اسم دیگری بنویس.", "The TV uses this name itself. Choose another one."))
        if (dir.list().orEmpty().any { it.equals(name, true) && it != but?.name }) throw No { tx("${quoted(name)} این‌جا هست. اسم دیگری بنویس.", "${quoted(name)} is already here. Choose another name.") }
    }

    /** This name, or where it is taken the same with a number. */
    fun fresh(dir: File, name: String, folder: Boolean): String {
        val there = dir.list().orEmpty().mapTo(HashSet()) { it.lowercase() }
        if (name.lowercase() !in there) return name
        val end = if (folder || '.' !in name) "" else "." + name.substringAfterLast('.')
        var stem = name.removeSuffix(end)
        while ((stem + end).toByteArray().size > 240) stem = stem.dropLast(1)
        return generateSequence(2) { it + 1 }.map { "$stem ($it)$end" }.first { it.lowercase() !in there }
    }

    /** All that is in it, itself first, the hidden things too. An IOException: it cannot be read. */
    fun all(f: File): List<File> = f.walkTopDown().onFail { _, e -> throw e }.toList()

    /** 0: that would take too long to know. */
    fun size(f: File): Long {
        val end = System.nanoTime() + 2_000_000_000
        return f.walkTopDown().sumOf { if (System.nanoTime() > end) return 0; if (it.isFile) it.length() else 0L }
    }

    /** What is new or gone in this folder is on the disk after this, whatever happens to the power: a flash keeps that apart from the files themselves. */
    fun settle(dir: File) { runCatching { FileChannel.open(dir.toPath(), StandardOpenOption.READ).use { it.force(true) } } }

    /** A place with nothing of Kashi's on it has no trace of it either. */
    fun tidy(root: File) { for (d in listOf("bin", "gone", "parts", "sent").map { File(root, "$OWN/$it") } + File(root, OWN)) d.delete() }

    fun quoted(name: String) = if (Tongue.english) "“\u2068$name\u2069”" else "«\u2068$name\u2069»"

    val SHUT = Words("این پوشه باز نشد", "This folder didn't open")
    val NOT_HERE = Words("این‌جا نمی‌شود چیزی را عوض کرد", "Nothing can be changed here")
}
