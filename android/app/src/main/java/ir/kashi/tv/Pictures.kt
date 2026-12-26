package ir.kashi.tv

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.os.Build
import android.util.Log
import java.io.File
import java.security.MessageDigest

/** A small picture of a film, taken out of the film itself once and kept. One is made at a time: it is heavy work for a box. */
class Pictures(private val dir: File) {
    init { dir.mkdirs() }

    /** Not for the main thread; the first time it takes a moment. Null: it has none. */
    fun of(f: File): File? {
        val kept = kept(f)
        if (!kept.exists()) synchronized(this) {
            if (!kept.exists()) {
                val b = runCatching { if (Names.kind(f.name) == Names.PICTURE) small(f, WIDTH) else frame(f) }.onFailure { Log.i("Pictures", "${f.name}: $it") }.getOrNull()
                val part = File(dir, "new")
                part.outputStream().use { b?.compress(Bitmap.CompressFormat.JPEG, 80, it) }           // an empty one: no need to try again
                part.renameTo(kept)
                trim()
            }
        }
        return kept.takeIf { it.length() > 0 }
    }

    fun bitmap(f: File): Bitmap? = of(f)?.let { BitmapFactory.decodeFile(it.path, BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 }) }

    private fun kept(f: File) = File(dir, MessageDigest.getInstance("SHA-1").digest("${f.path} ${f.length()} ${f.lastModified()}".toByteArray()).joinToString("") { "%02x".format(it) } + ".jpg")

    private fun trim() { dir.listFiles()?.takeIf { it.size > 1_200 }?.sortedBy { it.lastModified() }?.take(400)?.forEach { it.delete() } }

    private fun frame(f: File): Bitmap? {
        val r = MediaMetadataRetriever()
        try {
            r.setDataSource(f.path)
            if (Names.kind(f.name) == Names.SOUND) return r.embeddedPicture?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }?.let(::fit)
            val long = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
            val at = maxOf(long / 8, minOf(long / 2, 3_000L)) * 1000                                  // past the names and the black
            val b = if (Build.VERSION.SDK_INT >= 27) r.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, WIDTH, WIDTH) else r.getFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
            return b?.let(::fit)
        } finally { runCatching { r.release() } }
    }

    private fun fit(b: Bitmap): Bitmap = if (b.width <= WIDTH) b else Bitmap.createScaledBitmap(b, WIDTH, b.height * WIDTH / b.width, true)

    companion object {
        private const val WIDTH = 480

        /** Read at about [side] pixels, so a large picture never fills the box's memory. */
        fun small(f: File, side: Int): Bitmap? {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(f.path, o)
            o.inJustDecodeBounds = false; o.inSampleSize = 1
            while (maxOf(o.outWidth, o.outHeight) / (o.inSampleSize * 2) >= side) o.inSampleSize *= 2
            return BitmapFactory.decodeFile(f.path, o)
        }
    }
}
