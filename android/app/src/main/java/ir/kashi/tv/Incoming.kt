package ir.kashi.tv

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest

/** A file from a phone, in pieces, for the folder [path] of a place. Until all of it is here it lies hidden at the top, with a note: so it goes on after a restart too. */
class Incoming private constructor(private val root: File, val key: String, val path: String, val name: String, val size: Long) {
    private val file = file(root, key)
    @Volatile var got = 0L; private set
    /** The last piece of it may be asked for once more, when the answer to it was lost. */
    val whole get() = got == size
    val left get() = size - got

    /** Those of another place than its end are not taken: [got] tells where it is. */
    @Synchronized fun piece(at: Long, b: ByteArray) {
        if (!whole && file.length() < got) got = Films.sure(file)   // a flash that was out for a moment
        if (at != got || b.isEmpty() || whole) return
        if (at + b.size > size) throw No(tx("این فایل عوض شده. دوباره از اول بفرست.", "This file has changed. Send it again from the start."))
        RandomAccessFile(file, "rw").use { it.seek(at); it.write(b); if (at + b.size == size) it.fd.sync() }
        if (at + b.size == size) arrive()
        got += b.size
    }

    private fun arrive() {
        val dir = Folder.inside(root, path)?.takeIf { it.isDirectory || it.mkdirs() } ?: root
        if (!file.renameTo(File(dir, Filing.fresh(dir, name, false)))) throw IOException("no ${dir.path}")
        Filing.settle(dir)
        note(root, key).delete()
    }

    companion object {
        private fun dir(root: File) = File(root, "${Filing.OWN}/sent")
        private fun file(root: File, key: String) = File(dir(root), key)
        private fun note(root: File, key: String) = File(dir(root), "$key.json")

        /** The same name and size into the same folder is the same file: it goes on where it stopped. */
        fun key(path: String, name: String, size: Long) = MessageDigest.getInstance("SHA-256").digest("$path/$name/$size".toByteArray()).take(8).joinToString("") { "%02x".format(it) }
        fun begin(root: File, key: String, path: String, name: String, size: Long): Incoming = open(root, key) ?: Incoming(root, key, path, name, size).also {
            if (!dir(root).isDirectory && !dir(root).mkdirs()) throw No(Filing.NOT_HERE)
            note(root, key).writeText(JSONObject().put("path", path).put("name", name).put("size", size).toString())
        }

        /** Null: there is none. */
        fun open(root: File, key: String): Incoming? {
            if (!key.matches(Regex("[0-9a-f]{16}"))) return null
            val o = runCatching { JSONObject(note(root, key).readText()) }.getOrNull() ?: return null
            return Incoming(root, key, o.optString("path"), Names.safe(o.optString("name")), o.optLong("size")).apply { got = Films.sure(file) }
        }

        /** Those nobody went on with for a week. */
        fun sweep(root: File, now: Long, sane: Long) {
            if (now < sane) return
            for (f in dir(root).listFiles().orEmpty()) if (f.lastModified() !in sane..now) f.setLastModified(now) else if (f.lastModified() + Bin.WEEK < now) f.delete()
        }
    }
}
