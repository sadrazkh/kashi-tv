package ir.kashi.tv

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import java.io.File

/** The family's photos, sent from the phones (made smaller there) and shown one after another on the TV. */
class Photos(private val dir: File) {
    init { dir.mkdirs() }

    /** Newest first. */
    fun list(): List<String> = dir.list().orEmpty().filter { NAME.matches(it) }.sortedDescending()

    fun add(jpeg: ByteArray): String? {
        if (jpeg.size < 4 || jpeg[0] != 0xFF.toByte() || jpeg[1] != 0xD8.toByte()) return "این فایل عکس نیست"
        if (list().size >= MAX) return "جای عکس پر است. اول چند تا را پاک کن."
        if (dir.usableSpace < 300_000_000) return "حافظه‌ی باکس پر است"
        val part = File(dir, "new"); part.writeBytes(jpeg)
        return if (part.renameTo(File(dir, "${System.currentTimeMillis()}${System.nanoTime() % 1000 + 1000}.jpg"))) null else "ذخیره نشد"
    }

    fun remove(name: String): Boolean = file(name)?.delete() ?: false

    fun bytes(name: String, small: Boolean): ByteArray? {
        val f = file(name) ?: return null
        if (!small) return f.readBytes()
        val b = bitmap(name, 300) ?: return null
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 75, it) }.toByteArray()
    }

    /** Read at about [side] pixels, so a large picture never fills the box's memory. */
    fun bitmap(name: String, side: Int): Bitmap? {
        val f = file(name) ?: return null
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, o)
        o.inJustDecodeBounds = false; o.inSampleSize = 1
        while (maxOf(o.outWidth, o.outHeight) / (o.inSampleSize * 2) >= side) o.inSampleSize *= 2
        return BitmapFactory.decodeFile(f.path, o)
    }

    private fun file(name: String): File? = if (NAME.matches(name)) File(dir, name).takeIf { it.isFile } else null

    companion object {
        const val MAX = 400
        private val NAME = Regex("\\d+\\.jpg")
    }
}
