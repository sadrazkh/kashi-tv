package ir.kashi.tv

import android.hardware.input.InputManager
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.InputEvent
import android.view.KeyEvent
import dadb.AdbKeyPair
import dadb.AdbShellPacket
import dadb.AdbShellStream
import dadb.Dadb
import java.io.File
import java.net.ConnectException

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
    private var refused = 0
    private var pressed = 0

    /** Null when all is well. [setUp]: Kashi's other permissions are given on the way — from Android 13 on, only they. */
    @Synchronized fun connect(setUp: Boolean): String? {
        if (stream != null && !setUp) return null
        close()
        val key = File(dir, "adbkey"); val pub = File(dir, "adbkey.pub")
        return try {
            if (!key.exists() || !pub.exists()) AdbKeyPair.generate(key, pub)
            val adb = Dadb.create("127.0.0.1", 5555, AdbKeyPair.read(key, pub), connectTimeout = 3_000, socketTimeout = if (setUp) 50_000 else 8_000)
            this.adb = adb
            if (setUp) for (c in permissions()) adb.shell(c).let { if (it.exitCode != 0) Log.w(TAG, "$c: ${it.allOutput}") }
            if (RemoteKeys.REAL_KEYS) { close(); return null }
            val s = adb.openShell("CLASSPATH=$apk exec app_process / ${KeyShell::class.java.name}")
            val first = s.read()
            if (first !is AdbShellPacket.StdOut) {
                Log.w(TAG, "key shell: ${String(first.payload)}")
                close()
                return "اجازه‌ها داده شد، ولی این باکس جهت‌نمای ADB را قبول نکرد"
            }
            stream = s
            refused = 0; pressed = 0
            allowed.createNewFile()
            null
        } catch (e: ConnectException) { "ADB این باکس روشن نیست. در تنظیمات تلویزیون «USB debugging» را روشن کن." }
        catch (e: Exception) {
            Log.w(TAG, "adb", e)
            close()
            // not kept with "Always": each try would put the question on the TV again
            if (!setUp && ++refused >= 3) allowed.delete()
            "روی تلویزیون «Allow» را بزن (با تیک Always)، بعد اینجا دوباره امتحان کن"
        }
    }

    /** Whether the key was sent. While a line is being made there is none, and nobody waits for it here. */
    fun press(code: Int): Boolean = stream != null && synchronized(this) {
        try {
            // adbd says "got it" to each press and nobody reads that: a new line before they fill the old one
            if (++pressed >= 2000 && stream != null) connect(setUp = false)
            stream?.let { it.write("$code\n"); true } ?: false
        } catch (e: Exception) { close(); false }
    }

    @Synchronized fun close() { runCatching { stream?.close() }; runCatching { adb?.close() }; stream = null; adb = null }

    private fun permissions(): List<String> {
        val keys = "$pkg/$pkg.RemoteKeys"
        return listOf(
            "appops set $pkg ACCESS_RESTRICTED_SETTINGS allow",
            "old=$(settings get secure enabled_accessibility_services); case \"\$old\" in *$keys*) ;; null|'') settings put secure enabled_accessibility_services $keys ;; *) settings put secure enabled_accessibility_services \"\$old:$keys\" ;; esac; settings put secure accessibility_enabled 1",
            "cmd package set-home-activity $pkg/.HomeActivity",
            "appops set $pkg ACTIVATE_VPN allow",
            "dumpsys deviceidle whitelist +$pkg",
            "appops write-settings",                    // Android 14 would keep them for half an hour in memory only
            // Android 11 stops an app it gives this to. It is back in a moment, but the phone must have its answer first
            "nohup sh -c 'sleep 10; appops set $pkg REQUEST_INSTALL_PACKAGES allow; appops write-settings' >/dev/null 2>&1 &")
    }

    companion object { private const val TAG = "ShellKeys" }
}

/**
 * Not part of the app: `app_process` runs it as the shell user, who may press keys in any app. It
 * reads key codes, one on a line, and ends with the line it came by.
 */
object KeyShell {
    @JvmStatic fun main(args: Array<String>) {
        val input = InputManager::class.java.getDeclaredMethod("getInstance").invoke(null)
        val inject = InputManager::class.java.getMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType)
        println("ready")
        while (true) {
            val code = (readLine() ?: return).trim().toIntOrNull() ?: continue
            for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                val now = SystemClock.uptimeMillis()
                inject.invoke(input, KeyEvent(now, now, action, code, 0, 0, -1, 0, 0, InputDevice.SOURCE_KEYBOARD), 0)
            }
        }
    }
}
