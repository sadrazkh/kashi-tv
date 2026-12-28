package ir.kashi.tv

import android.app.Application
import android.app.Instrumentation
import android.content.Context
import android.content.Intent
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

    private val live by lazy {
        (if (Build.VERSION.SDK_INT >= 28) getProcessName() else runCatching { File("/proc/self/cmdline").readText() }.getOrDefault("").trim('\u0000')).endsWith(":live")
    }

    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        BackupBox.arrive(base, own = !live)                     // nothing in either process has read a setting yet, no provider either
    }

    override fun onCreate() {
        super.onCreate()
        if (live) { LiveWay.take(this); ir.kashi.live.Phone.take(this) }
        else {
            vpn = Instrumentation.newApplication(IRApp::class.java, baseContext).also { it.onCreate() }
            if (BackupBox.arrived(this)) Kashi.told(Intent.ACTION_MY_PACKAGE_REPLACED)                 // back to the front as after an update
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        vpn?.onTrimMemory(level)
    }
}
