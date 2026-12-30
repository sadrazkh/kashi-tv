package ir.kashi.tv

import java.io.File
import java.io.IOException

/** A look into the folders of one place. [path] is always from that place's own top, and leads nowhere outside it. */
object Folder {
    class Entry(val file: File, val path: String, val kind: String, val title: String, val size: Long)

    /** What nobody put there to be seen. "Android" is where the apps keep theirs. */
    private val HIDDEN = setOf("android", "lost.dir", "system volume information", "\$recycle.bin", "found.000")
    fun shows(f: File) = !f.name.startsWith(".") && f.name.lowercase() !in HIDDEN

    /** Android 11 and newer make these on every flash they meet. While there is nothing in one, it only stands before the films. */
    private val MADE = setOf("alarms", "audiobooks", "dcim", "documents", "download", "movies", "music", "notifications", "pictures", "podcasts", "recordings", "ringtones")
    private fun empty(f: File) = f.name.lowercase() in MADE && f.isDirectory && f.listFiles()?.none(::shows) == true

    /** Null: outside [root], or not there. */
    fun find(root: File, path: String): File? = inside(root, path)?.takeIf { it.exists() }

    /** The same for what need not be there. */
    fun inside(root: File, path: String): File? {
        val f = try { File(root, path).canonicalFile } catch (e: IOException) { return null }
        val top = root.canonicalFile
        val inside = f == top || f.path.startsWith(top.path.trimEnd(File.separatorChar) + File.separator)
        return f.takeIf { inside && generateSequence(it) { p -> p.parentFile }.takeWhile { p -> p != top }.all(::shows) }
    }

    fun pathOf(root: File, f: File): String = f.path.removePrefix(root.canonicalFile.path).replace(File.separatorChar, '/').trim('/')

    /** Folders first, then the films, in the order a person counts. Null: there is no such folder, or it cannot be read. */
    fun list(root: File, path: String): List<Entry>? {
        val dir = find(root, path)?.takeIf { it.isDirectory } ?: return null
        val all = dir.listFiles() ?: return null
        val top = dir == root.canonicalFile
        var looks = 150                                  // each is a wait for a slow flash
        return all.filter { shows(it) && !(top && empty(it)) }.map { f ->
            if (!f.isDirectory) entry(root, f)
            else (if (looks-- > 0) onlyFilm(f) else null)?.let { entry(root, it) } ?: Entry(f, pathOf(root, f), Names.FOLDER, f.name, 0)
        }.sortedWith(compareBy<Entry> { RANK.indexOf(it.kind) }.thenBy(Names.ORDER) { it.title })
    }
    private val RANK = listOf(Names.FOLDER, Names.VIDEO, Names.SOUND, Names.PICTURE, Names.APP, Names.SUB, Names.OTHER)

    private fun entry(root: File, f: File): Entry {
        val kind = Names.kind(f.name)
        return Entry(f, pathOf(root, f), kind, if (kind == Names.VIDEO) Names.title(f.name) else if (kind == Names.OTHER || kind == Names.APP) f.name else Names.stem(f.name), f.length())
    }

    /** A film often comes in a folder of its own, with a picture and a note beside it: that folder is the film. */
    private fun onlyFilm(dir: File): File? {
        val all = dir.listFiles()?.filter(::shows) ?: return null
        val film = all.filter { it.isFile && Names.kind(it.name) == Names.VIDEO }.singleOrNull() ?: return null
        return film.takeIf { all.none { f -> f.isDirectory || Names.kind(f.name) == Names.SOUND } }
    }

    /** The one after it, when films in a folder go on from each other. */
    fun next(film: File): File? {
        val all = film.parentFile?.listFiles()?.filter { shows(it) && it.isFile && Names.kind(it.name) == Names.kind(film.name) }?.sortedWith(compareBy(Names.ORDER) { it.name }) ?: return null
        return all.getOrNull(all.indexOfFirst { it.name == film.name } + 1).takeIf { all.any { f -> f.name == film.name } }
    }

    /** Whether [next] goes on from [film] by itself: both are parts of one series. Two films of a folder have nothing to do with each other. */
    fun goesOn(film: File, next: File): Boolean {
        val (a, b) = listOf(film, next).map { Names.episode(it.name) ?: return false }
        return a.first.equals(b.first, ignoreCase = true)
    }

    /** The subtitles that belong to it: those that begin as it does, or all of a folder it is the only film of. */
    fun subs(film: File): List<File> {
        val all = film.parentFile?.listFiles()?.filter { it.isFile && shows(it) }.orEmpty()
        val subs = all.filter { Names.kind(it.name) == Names.SUB }.sortedWith(compareBy(Names.ORDER) { it.name })
        val alone = all.count { Names.kind(it.name) == Names.VIDEO } <= 1
        val stem = Names.stem(film.name).lowercase()
        return subs.filter { alone || it.name.lowercase().startsWith(stem) }.take(8)
    }

    val GONE = Words("این فایل دیگر نیست", "This file is gone")
}
