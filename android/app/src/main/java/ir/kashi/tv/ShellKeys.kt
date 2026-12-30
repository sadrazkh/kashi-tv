package ir.kashi.tv

import android.hardware.input.InputManager
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.InputEvent
import android.view.KeyEvent
import android.view.MotionEvent
import dadb.AdbKeyPair
import dadb.AdbShellPacket
import dadb.AdbShellStream
import dadb.Dadb
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.ConnectException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

/**
 * Real key presses below Android 13, by the box's own ADB: with "USB debugging" on, many boxes also
 * listen at port 5555, and an app may knock there as a computer would. Android asks once on the TV.
 * What is started through it is [KeyShell], from this very APK.
 */
class ShellKeys(private val dir: File, private val apk: String, private val pkg: String) {
    private var adb: Dadb? = null
    @Volatile private var stream: AdbShellStream? = null
    val up get() = stream != null

    private val allowed = File(dir, "adb-allowed")
    /** Said yes to before: it can be taken up again without a question on the TV. */
    val known get() = allowed.exists()
    val how get() = if (up) "up" else if (known) "known" else "none"
    private var refused = 0
    private var pressed = 0

    /** Null when all is well. [setUp]: Kashi's other permissions are given on the way — from Android 13 on, only they. */
    @Synchronized fun connect(setUp: Boolean): String? {
        if (stream != null && !setUp) return null
        if (!setUp) homeFirst()
        close()
        val key = File(dir, "adbkey"); val pub = File(dir, "adbkey.pub")
        return try {
            if (!key.exists() || !pub.exists()) AdbKeyPair.generate(key, pub)
            val adb = Dadb.create("127.0.0.1", 5555, AdbKeyPair.read(key, pub), connectTimeout = 3_000, socketTimeout = if (setUp) 50_000 else 8_000)
            this.adb = adb
            if (setUp) for (c in permissions()) adb.shell(c).let { if (it.exitCode != 0) Log.w(TAG, "$c: ${it.allOutput}") }
            // the line is kept for run()
            if (RemoteKeys.REAL_KEYS) { adb.shell("true"); refused = 0; allowed.createNewFile(); return null }
            val s = adb.openShell("CLASSPATH=$apk exec app_process / ${KeyShell::class.java.name}")
            val first = s.read()
            if (first !is AdbShellPacket.StdOut) {
                Log.w(TAG, "key shell: ${String(first.payload)}")
                close()
                return tx("اجازه‌ها داده شد، ولی این باکس جهت‌نمای ADB را قبول نکرد", "The permissions were given, but this box did not take the arrow keys over ADB")
            }
            stream = s
            refused = 0; pressed = 0
            allowed.createNewFile()
            null
        } catch (e: ConnectException) { tx("ADB این باکس روشن نیست. در تنظیمات تلویزیون «USB debugging» را روشن کن.", "ADB is off on this box. Turn on USB debugging in the TV’s settings.") }
        catch (e: Exception) {
            Log.w(TAG, "adb", e)
            close()
            // not kept with "Always": each try would put the question on the TV again
            if (!setUp && ++refused >= 3) allowed.delete()
            tx("روی تلویزیون «Allow» را بزن (با تیک Always)، بعد اینجا دوباره امتحان کن", "Press Allow on the TV (with Always ticked), then try again here")
        }
    }

    /**
     * In the first seconds of a start Kashi's own screen is still on its way. Where the key was not kept Android asks anew, and that
     * screen would come over the question: nobody could answer it, and until the next start Android shows no other one.
     */
    private fun homeFirst() {
        while (HomeActivity.live == null && SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime() < 10_000) Thread.sleep(250)
    }

    /** Something else as the shell user, on the same line: a second one could be asked about on the TV. Null: there is no line. */
    fun run(command: String): AdbShellStream? {
        val a = synchronized(this) { if (adb == null && known) connect(setUp = false); adb } ?: return null
        return try { a.openShell(command) } catch (e: Exception) { close(); throw e }
    }

    /**
     * All that a command says; null: there is no line, or it took longer than this. [ask] is a line for it to
     * read: what comes from outside goes that way, never into the command. The keys go on meanwhile.
     */
    fun output(command: String, seconds: Long, ask: String? = null): String? {
        val stream = AtomicReference<AdbShellStream>()
        val said = CompletableFuture<String?>()
        thread(name = "shell", isDaemon = true) {
            said.complete(runCatching {
                run(command)?.let { s -> stream.set(s); if (ask != null) s.write("$ask\n"); all(s) }
            }.onFailure { Log.w(TAG, "$command: $it") }.getOrNull())
        }
        return try { said.get(seconds, TimeUnit.SECONDS) } catch (e: TimeoutException) { Log.w(TAG, "$command: too long"); null }
        finally { runCatching { stream.get()?.close() } }
    }

    /** As bytes first: a letter may come in two packets. */
    private fun all(s: AdbShellStream): String {
        val out = ByteArrayOutputStream()
        while (true) {
            when (val p = s.read()) {
                is AdbShellPacket.StdOut -> out.write(p.payload)
                is AdbShellPacket.StdError -> Log.w(TAG, String(p.payload))
                is AdbShellPacket.Exit -> return String(out.toByteArray())
            }
        }
    }

    /** A finger at this point of the TV. */
    fun tap(x: Int, y: Int): Boolean = send("$x $y")

    /** Whether the key was sent. While a line is being made there is none, and nobody waits for it here. */
    fun press(code: Int): Boolean = send("$code")

    private fun send(line: String): Boolean = stream != null && synchronized(this) {
        try {
            // adbd says "got it" to each press and nobody reads that: a new line before they fill the old one
            if (++pressed >= 2000 && stream != null) connect(setUp = false)
            stream?.let { it.write("$line\n"); true } ?: false
        } catch (e: Exception) { close(); false }
    }

    @Synchronized fun close() { runCatching { stream?.close() }; runCatching { adb?.close() }; stream = null; adb = null }

    private fun permissions(): List<String> {
        val keys = "$pkg/$pkg.RemoteKeys"; val now = "$pkg/$pkg.NowListener"
        /** Beside those that others have there. */
        fun add(setting: String, one: String) = "old=$(settings get secure $setting); case \"\$old\" in *$one*) ;; null|'') settings put secure $setting $one ;; *) settings put secure $setting \"\$old:$one\" ;; esac"
        return listOfNotNull(
            "appops set $pkg ACCESS_RESTRICTED_SETTINGS allow",
            add("enabled_accessibility_services", keys) + "; settings put secure accessibility_enabled 1",
            // from Android 8.1 on that setting only tells what is held elsewhere, and to write there gives nothing
            if (Build.VERSION.SDK_INT >= 27) "cmd notification allow_listener $now" else add(NowListener.SETTING, now),
            "pm grant $pkg android.permission.WRITE_SECURE_SETTINGS",       // with it Kashi puts these back by itself (Access)
            "cmd package set-home-activity $pkg/.HomeActivity",
            "appops set $pkg ACTIVATE_VPN allow",
            "appops set $pkg SYSTEM_ALERT_WINDOW allow",        // a message over a film: from Android 10 on only such an app may open a screen over another
            // to see the Wi-Fi nets (Wifi), and to make one of its own for a phone (Hotspot)
            "pm grant $pkg android.permission.ACCESS_COARSE_LOCATION",
            "pm grant $pkg android.permission.ACCESS_FINE_LOCATION",
            "pm grant $pkg android.permission.NEARBY_WIFI_DEVICES".takeIf { Build.VERSION.SDK_INT >= 33 },
            "dumpsys deviceidle whitelist +$pkg",
            *Places.permissions(pkg).toTypedArray(),            // the files on a flash
            "appops write-settings",                    // Android 14 would keep them for half an hour in memory only
            // Android 11 stops an app it gives this to. It is back in a moment, but the phone must have its answer first
            "nohup sh -c 'sleep 10; appops set $pkg REQUEST_INSTALL_PACKAGES allow; appops write-settings' >/dev/null 2>&1 &")
    }

    companion object { private const val TAG = "ShellKeys" }
}

/**
 * Not part of the app: `app_process` runs it as the shell user, who may press keys in any app. It
 * reads key codes, one on a line, or the two numbers of a point to touch, and ends with the line it came by.
 */
object KeyShell {
    @JvmStatic fun main(args: Array<String>) {
        val input = InputManager::class.java.getDeclaredMethod("getInstance").invoke(null)
        val inject = InputManager::class.java.getMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType)
        println("ready")
        // it stands here as long as the box is on and makes hardly anything new, so Android would never clear away what its start left behind
        System.gc()
        while (true) {
            val n = (readLine() ?: return).trim().split(' ').map { it.toIntOrNull() ?: 0 }
            if (n.size == 2) {
                val down = SystemClock.uptimeMillis()
                for (action in intArrayOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
                    val e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, n[0].toFloat(), n[1].toFloat(), 0)
                    e.source = InputDevice.SOURCE_TOUCHSCREEN
                    inject.invoke(input, e, 0)
                    if (action == MotionEvent.ACTION_DOWN) Thread.sleep(60)
                }
                continue
            }
            val code = n[0]
            for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                val now = SystemClock.uptimeMillis()
                inject.invoke(input, KeyEvent(now, now, action, code, 0, 0, -1, 0, 0, InputDevice.SOURCE_KEYBOARD), 0)
            }
        }
    }
}
