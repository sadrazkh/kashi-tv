package ir.kashi.tv

import android.graphics.Bitmap
import java.io.ByteArrayOutputStream
import java.io.File

/** The family's photos, sent from the phones (made smaller there) and shown one after another on the TV. */
class Photos(private val dir: File) {
    init { dir.mkdirs() }

    /** Newest first. */
    fun list(): List<String> = dir.list().orEmpty().filter { NAME.matches(it) }.sortedDescending()

    fun files(): List<File> = list().map { File(dir, it) }

    fun add(jpeg: ByteArray): String? {
        if (jpeg.size < 4 || jpeg[0] != 0xFF.toByte() || jpeg[1] != 0xD8.toByte()) return tx("این فایل عکس نیست", "This file is not a photo")
        if (list().size >= MAX) return tx("جای عکس پر است. اول چند تا را پاک کن.", "No room for more photos. Delete a few first.")
        if (dir.usableSpace < 300_000_000) return tx("حافظه‌ی باکس پر است", "The box’s storage is full")
        val part = File(dir, "new"); part.writeBytes(jpeg)
        return if (part.renameTo(File(dir, "${System.currentTimeMillis()}${System.nanoTime() % 1000 + 1000}.jpg"))) null else tx("ذخیره نشد", "It was not saved")
    }

    fun remove(name: String): Boolean = file(name)?.delete() ?: false

    fun bytes(name: String, small: Boolean): ByteArray? {
        val f = file(name) ?: return null
        if (!small) return f.readBytes()
        val b = bitmap(name, 300) ?: return null
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 75, it) }.toByteArray()
    }

    fun bitmap(name: String, side: Int): Bitmap? = file(name)?.let { Pictures.small(it, side) }

    private fun file(name: String): File? = if (NAME.matches(name)) File(dir, name).takeIf { it.isFile } else null

    companion object {
        const val MAX = 400
        val NAME = Regex("\\d+\\.jpg")
    }
}
