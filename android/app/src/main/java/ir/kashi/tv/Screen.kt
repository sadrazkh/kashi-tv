package ir.kashi.tv

import android.annotation.SuppressLint
import android.app.Application
import android.app.Instrumentation
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.Point
import android.graphics.Rect
import android.media.Image
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Surface
import android.view.WindowManager
import dadb.AdbShellPacket
import dadb.AdbShellStream
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.FileOutputStream
import java.io.FileDescriptor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread

/**
 * The TV's picture for the phones, made only while one of them looks. The quick way is [ScreenShell],
 * through the box's own ADB; without it Android 11 and later give the key service one picture a second.
 */
class Screen(private val ctx: Context, private val shell: ShellKeys) {
    /** [jpeg] is null for a picture that is all black: a film Android shows to nobody else, or a TV at rest. */
    class Shot(val n: Long, val jpeg: ByteArray?)

    private val lock = Object()
    private var shot: Shot? = null
    private var last = System.currentTimeMillis()               // numbers that go on after a restart
    private var asked = 0L
    private var running = false

    /** The TV's own size. */
    val size: Point get() = Point().also { @Suppress("DEPRECATION") ctx.getSystemService(WindowManager::class.java).defaultDisplay.getRealSize(it) }

    val can get() = shell.known || RemoteKeys.canLook

    /** Waits up to [ms] for a picture after number [after]. */
    fun next(after: Long, ms: Long): Shot? {
        val end = SystemClock.uptimeMillis() + ms
        synchronized(lock) {
            while (true) {
                asked = SystemClock.uptimeMillis()
                if (!running && can) { running = true; thread(name = "screen") { look() } }
                shot?.let { if (it.n != after) return it }
                val left = end - SystemClock.uptimeMillis()
                if (left <= 0) return null
                lock.wait(minOf(left, 1_000))
            }
        }
    }

    private fun wanted() = synchronized(lock) { SystemClock.uptimeMillis() - asked < 12_000 }

    private fun show(jpeg: ByteArray?) {
        synchronized(lock) {
            if (jpeg == null && shot != null && shot?.jpeg == null) return
            last = maxOf(last + 1, System.currentTimeMillis())
            shot = Shot(last, jpeg)
            lock.notifyAll()
        }
    }

    private fun look() {
        try {
            while (wanted()) {
                if (!(shell.known && byShell()) && !byService()) Thread.sleep(3_000)
            }
        } catch (e: Exception) { Log.w(TAG, "screen", e) }
        finally { synchronized(lock) { running = false; shot = null } }
    }

    /** False when it gave no picture at all. */
    private fun byShell(): Boolean {
        val s = size
        val w = minOf(WIDTH, s.x); val h = w * s.y / s.x
        var any = false
        val stream = runCatching { shell.run("CLASSPATH=${ctx.applicationInfo.sourceDir} exec app_process / ${ScreenShell::class.java.name} $w $h ${s.x} ${s.y}") }
            .onFailure { Log.w(TAG, "shell", it) }.getOrNull() ?: return false
        try {
            val from = Frames(stream)
            var busySince = 0L
            while (wanted()) {
                val t = SystemClock.uptimeMillis()
                stream.write("\n")
                val f = from.next() ?: break
                if (f.size == 0) { any = true; busySince = 0; continue }         // nothing has moved
                any = true
                show(if (f.size == 1) null else f)
                // a film moves all the time: a few pictures a second are enough of it, and leave the box to play it
                if (busySince == 0L) busySince = t
                Thread.sleep((if (t - busySince > 3_000) 350 else 90) - minOf(80, SystemClock.uptimeMillis() - t))
            }
        } catch (e: Exception) { Log.w(TAG, "shell: ${e.message}") }
        finally { runCatching { stream.close() } }
        return any
    }

    private fun byService(): Boolean {
        val service = RemoteKeys.live?.takeIf { RemoteKeys.canLook } ?: return false
        var seen = 0
        while (wanted() && RemoteKeys.live === service) {
            val b = service.look() ?: return seen > 0
            val s = size
            val small = Bitmap.createScaledBitmap(b, minOf(WIDTH, s.x), minOf(WIDTH, s.x) * s.y / s.x, true)
            val sum = Pixels.sum(small)
            if (sum != seen) { seen = sum; show(if (sum == 0) null else Pixels.jpeg(small)) }
            Thread.sleep(if (Build.VERSION.SDK_INT >= 34) 350 else 1_050)       // more often Android refuses
            if (seen == 0) seen = 1
        }
        return true
    }

    /** [size][that many bytes] out of the shell's packets. */
    private class Frames(private val s: AdbShellStream) {
        private var rest = ByteArray(0)
        private var at = 0
        private fun take(b: ByteArray): Boolean {
            var n = 0
            while (n < b.size) {
                if (at == rest.size) {
                    when (val p = s.read()) {
                        is AdbShellPacket.StdOut -> { rest = p.payload; at = 0 }
                        is AdbShellPacket.StdError -> Log.w(TAG, String(p.payload))
                        else -> return false
                    }
                    continue
                }
                val k = minOf(b.size - n, rest.size - at)
                System.arraycopy(rest, at, b, n, k); n += k; at += k
            }
            return true
        }
        fun next(): ByteArray? {
            val head = ByteArray(4)
            if (!take(head)) return null
            val b = ByteArray(ByteBuffer.wrap(head).int.also { check(it in 0..8_000_000) { "size $it" } })
            return if (take(b)) b else null
        }
    }

    companion object {
        const val TAG = "Screen"
        /** Enough to read the TV by on a phone, and light on the box. */
        private const val WIDTH = 960
    }
}

private object Pixels {
    /** Tells two pictures apart by some of their points; 0: all of them are black. */
    fun sum(b: Bitmap): Int {
        val row = IntArray(b.width); var h = 17; var light = false
        for (y in 0 until b.height step 3) {
            b.getPixels(row, 0, b.width, 0, y, b.width, 1)
            for (x in y % 5 until b.width step 5) {
                val p = row[x] and 0xf8f8f8
                if (p and 0xf0f0f0 != 0) light = true
                h = h * 31 + p
            }
        }
        return if (!light) 0 else if (h == 0) 1 else h
    }
    fun jpeg(b: Bitmap): ByteArray = ByteArrayOutputStream(80_000).also { b.compress(Bitmap.CompressFormat.JPEG, 62, it) }.toByteArray()
}

/**
 * Not part of the app: `app_process` runs it as the shell user, who may see the screen. Arguments: the
 * picture's size and the TV's. For each line it is given it answers with one picture, as a size and that
 * many bytes, once the screen is another than in the last one; with size 0 when it stays the same for a
 * second, and with one single byte when it is all black.
 */
@SuppressLint("PrivateApi", "BlockedPrivateApi", "DiscouragedPrivateApi", "SoonBlockedPrivateApi")
object ScreenShell {
    @JvmStatic fun main(args: Array<String>) {
        val (w, h, dw, dh) = args.map { it.toInt() }
        @Suppress("DEPRECATION") Looper.prepareMainLooper()
        // what a framework class prints must not come between the pictures
        val out = DataOutputStream(FileOutputStream(FileDescriptor.out).buffered(1 shl 16))
        System.setOut(System.err)
        val mirror = runCatching { Mirror(w, h, dw, dh) }.onFailure { System.err.println("mirror: $it / ${it.cause}") }.getOrNull()
        var plain = mirror == null
        var seen = 0; var first = true
        while (true) {
            readLine() ?: break
            val end = SystemClock.uptimeMillis() + if (first) 2_500 else 1_000
            var sent = false
            while (!sent) {
                val b = if (plain) { if (!first) Thread.sleep(250); shot(w, h) } else mirror!!.next(maxOf(1, end - SystemClock.uptimeMillis()))
                if (b == null && first && !plain) { plain = true; System.err.println("mirror: no picture"); continue }
                val sum = b?.let { Pixels.sum(it) }
                if (sum != null && (first || sum != seen)) {
                    first = false; seen = sum
                    if (sum == 0) { out.writeInt(1); out.write(0) } else Pixels.jpeg(b).let { out.writeInt(it.size); out.write(it) }
                    sent = true
                } else if (SystemClock.uptimeMillis() >= end) { out.writeInt(0); sent = true }
            }
            out.flush()
        }
        System.exit(0)
    }

    /** Android's own command for it, slower: the way when the other is not there. */
    private fun shot(w: Int, h: Int): Bitmap? = runCatching {
        val p = ProcessBuilder("screencap").redirectError(ProcessBuilder.Redirect.to(java.io.File("/dev/null"))).start()
        val all = p.inputStream.use { it.readBytes() }
        val head = ByteBuffer.wrap(all).order(ByteOrder.LITTLE_ENDIAN)
        val sw = head.int; val sh = head.int; val format = head.int
        val pixels = sw * sh * 4
        if (format != PixelFormat.RGBA_8888 && format != PixelFormat.RGBX_8888 || all.size < pixels + 12) return null
        val b = Bitmap.createBitmap(sw, sh, Bitmap.Config.ARGB_8888)
        b.copyPixelsFromBuffer(ByteBuffer.wrap(all, all.size - pixels, pixels).slice())
        Bitmap.createScaledBitmap(b, w, h, true).also { if (it !== b) b.recycle() }
    }.onFailure { System.err.println("screencap: $it") }.getOrNull()

    /** A second display that shows what the first one does, and is drawn into memory. */
    private class Mirror(private val w: Int, private val h: Int, dw: Int, dh: Int) {
        private val lock = Object()
        private var held: Image? = null
        private var fresh = false
        private val reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 3)
        private val display: Any?

        init {
            val hands = HandlerThread("pictures").apply { start() }
            reader.setOnImageAvailableListener({ r ->
                val i = runCatching { r.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
                synchronized(lock) { held?.close(); held = i; fresh = true; lock.notifyAll() }
            }, Handler(hands.looper))
            display = runCatching { byManager() }.getOrElse { e ->
                System.err.println("display manager: $e / ${e.cause}")
                bySurface(reader.surface, Rect(0, 0, dw, dh), Rect(0, 0, w, h))
            }
        }

        private fun byManager(): Any? {
            asShell()
            return Class.forName("android.hardware.display.DisplayManager")
                .getMethod("createVirtualDisplay", String::class.java, Int::class.java, Int::class.java, Int::class.java, Surface::class.java)
                .invoke(null, "kashi", w, h, 0, reader.surface) ?: error("none")
        }

        private fun bySurface(to: Surface, from: Rect, into: Rect): IBinder {
            val c = Class.forName("android.view.SurfaceControl")
            // the shell may make one that is shown protected content too, until Android 12
            val d = c.getMethod("createDisplay", String::class.java, Boolean::class.java).invoke(null, "kashi", Build.VERSION.SDK_INT <= 30) as IBinder
            c.getMethod("openTransaction").invoke(null)
            try {
                c.getMethod("setDisplaySurface", IBinder::class.java, Surface::class.java).invoke(null, d, to)
                c.getMethod("setDisplayProjection", IBinder::class.java, Int::class.java, Rect::class.java, Rect::class.java).invoke(null, d, 0, from, into)
                c.getMethod("setDisplayLayerStack", IBinder::class.java, Int::class.java).invoke(null, d, 0)
            } finally { c.getMethod("closeTransaction").invoke(null) }
            return d
        }

        /** The picture of now, when it is another one than the last; waits for it. */
        fun next(ms: Long): Bitmap? = synchronized(lock) {
            if (!fresh) lock.wait(ms)
            val i = held
            if (!fresh || i == null) return null
            fresh = false
            val p = i.planes[0]
            val wide = Bitmap.createBitmap(p.rowStride / p.pixelStride, h, Bitmap.Config.ARGB_8888)
            wide.copyPixelsFromBuffer(p.buffer.apply { rewind() })
            if (wide.width == w) wide else Bitmap.createBitmap(wide, 0, 0, w, h)
        }

        /** Android 14's own call for it asks what app this is: the shell. */
        private fun asShell() {
            val c = Class.forName("android.app.ActivityThread")
            val t = c.getDeclaredConstructor().apply { isAccessible = true }.newInstance()
            fun set(owner: Class<*>, name: String, on: Any?, v: Any?) = owner.getDeclaredField(name).apply { isAccessible = true }.set(on, v)
            set(c, "sCurrentActivityThread", null, t)
            set(c, "mSystemThread", t, true)
            runCatching {
                val k = Class.forName("android.app.ConfigurationController").getDeclaredConstructor(Class.forName("android.app.ActivityThreadInternal"))
                set(c, "mConfigurationController", t, k.apply { isAccessible = true }.newInstance(t))
            }
            runCatching {
                val b = Class.forName("android.app.ActivityThread\$AppBindData")
                val bound = b.getDeclaredConstructor().apply { isAccessible = true }.newInstance()
                set(b, "appInfo", bound, ApplicationInfo().apply { packageName = SHELL })
                set(c, "mBoundApplication", t, bound)
            }
            runCatching {
                val system = c.getDeclaredMethod("getSystemContext").invoke(t) as Context
                val me = object : ContextWrapper(system) {
                    override fun getPackageName() = SHELL
                    override fun getOpPackageName() = SHELL
                    override fun getApplicationContext(): Context = this
                }
                set(c, "mInitialApplication", t, Instrumentation.newApplication(Application::class.java, me))
            }
        }
    }

    private const val SHELL = "com.android.shell"
}
