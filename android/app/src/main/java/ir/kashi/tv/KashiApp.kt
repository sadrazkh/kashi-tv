package ir.kashi.tv

import android.app.Application
import android.app.Instrumentation
import android.os.Build
import com.irnetfree.vpn.IRApp
import java.io.File

/**
 * Kashi runs in two processes: its own, with the VPN in it, and the live TV's (android/live's manifest).
 * IRNetFree's application (its log, its crash file and TLS 1.3 on Android 8 and 9) is for the first alone:
 * a second one would put the running VPN's log aside each time the live TV is opened.
 */
class KashiApp : Application() {
    private var vpn: Application? = null

    override fun onCreate() {
        super.onCreate()
        val process = if (Build.VERSION.SDK_INT >= 28) getProcessName() else runCatching { File("/proc/self/cmdline").readText() }.getOrDefault("").trim('\u0000')
        if (process.endsWith(":live")) { LiveWay.take(this); ir.kashi.live.Phone.take(this) }
        else vpn = Instrumentation.newApplication(IRApp::class.java, baseContext).also { it.onCreate() }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        vpn?.onTrimMemory(level)
    }
}
