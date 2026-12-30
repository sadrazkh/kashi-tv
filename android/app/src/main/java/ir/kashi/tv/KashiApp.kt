package ir.kashi.tv

import android.app.Application
import android.app.Instrumentation
import android.content.Context
import android.content.Intent
import android.os.Build
import com.irnetfree.vpn.IRApp
import java.io.File

/**
 * Kashi runs in three processes: its own, with the VPN in it, the live TV's (android/live's manifest) and Kashi Film's (android/film's).
 * IRNetFree's application (its log, its crash file and TLS 1.3 on Android 8 and 9) is for the first alone:
 * a second one would put the running VPN's log aside each time one of the others is opened.
 */
class KashiApp : Application() {
    private var vpn: Application? = null

    /** "live", "film", or nothing: Kashi's own. */
    private val part by lazy {
        (if (Build.VERSION.SDK_INT >= 28) getProcessName() else runCatching { File("/proc/self/cmdline").readText() }.getOrDefault("").trim('\u0000')).substringAfter(':', "")
    }

    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        BackupBox.arrive(base, own = part.isEmpty())            // nothing in any process has read a setting yet, no provider either
    }

    override fun onCreate() {
        super.onCreate()
        if (part == "live") {
            LiveWay.take(this, LiveWay.PKG); ir.kashi.live.Phone.take(this)
            // before it records, kashi-live looks a name up to keep off the home's own addresses: behind the VPN the far end does
            // that. What it opens is https alone, so nothing at home could answer to another's name anyway.
            ir.kashi.live.Names.elsewhere = { LiveWay.told(this, LiveWay.PKG) }
        } else if (part == FilmApp.PART) LiveWay.take(this, FilmApp.PKG)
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
