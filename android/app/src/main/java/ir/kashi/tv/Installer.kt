package ir.kashi.tv

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import kotlinx.coroutines.flow.MutableStateFlow
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** Puts an app on the box: a file from a phone at home, or a download. Android itself asks for the last word on the TV. */
class Installer(private val ctx: Context, private val show: (Intent) -> String?) {
    /** How it goes, for the phone to show; empty: nothing was asked for yet. */
    val said = MutableStateFlow("")
    private val busy = AtomicBoolean()

    fun file(apk: InputStream, size: Long): String? {
        begin()?.let { return it }
        return try { write(apk, size, "از گوشی می‌رسد"); null }
        catch (e: Exception) { "فایل کامل نرسید".also { said.value = it } }
        finally { busy.set(false) }
    }

    fun url(url: String): String? {
        begin()?.let { return it }
        said.value = "دانلود شروع شد"
        thread(name = "install") {
            try {
                val c = follow(url)
                if (c.responseCode != 200) said.value = "دانلود نشد: ${c.responseCode}"
                else if ((c.contentType ?: "").startsWith("text/")) said.value = "این نشانی خود فایل نیست، یک صفحه است"
                else c.inputStream.use { write(it, c.contentLengthLong, "دانلود می‌شود") }
            } catch (e: Exception) { said.value = "دانلود نشد. اینترنت باکس یا نشانی را نگاه کن." }
            finally { busy.set(false) }
        }
        return null
    }

    /** The newest release of Kashi, when it is newer than this one. */
    fun update(): String? = try {
        val c = (URL("$RELEASES/latest").openConnection() as HttpURLConnection).apply { instanceFollowRedirects = false; connectTimeout = 10_000; readTimeout = 10_000 }
        val tag = c.getHeaderField("Location").orEmpty().substringAfter("/tag/", "").removePrefix("v")
        val abi = if (Process.is64Bit()) "arm64-v8a" else "armeabi-v7a"
        if (tag.isEmpty()) "هنوز نسخه‌ی نهایی منتشر نشده" else if (tag == BuildConfig.VERSION_NAME || codeOf(tag) < BuildConfig.VERSION_CODE) "تازه‌ترین نسخه را داری" else url("$RELEASES/download/v$tag/kashi-tv-$abi.apk")
    } catch (e: Exception) { "به گیت‌هاب نرسیدم" }

    private fun begin(): String? {
        if (!ctx.packageManager.canRequestPackageInstalls()) {
            show(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")))
            return "روی تلویزیون اجازه‌ی نصب را برای «کاشی» روشن کن و دوباره بفرست"
        }
        return if (busy.compareAndSet(false, true)) null else "یک نصب دیگر در راه است"
    }

    private fun write(from: InputStream, size: Long, doing: String) {
        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        if (size > 0) params.setSize(size)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)   // for what Kashi installed itself
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            try {
                s.openWrite("app", 0, if (size > 0) size else -1).use { out ->
                    val b = ByteArray(1 shl 16); var done = 0L
                    while (size <= 0 || done < size) {
                        val n = from.read(b, 0, if (size > 0) minOf(b.size.toLong(), size - done).toInt() else b.size)
                        if (n < 0) break
                        out.write(b, 0, n); done += n
                        said.value = if (size > 0) "$doing: ${done * 100 / size}٪" else "$doing: ${done / 1_000_000} مگابایت"
                    }
                    if (size > 0 && done < size) throw java.io.EOFException()
                    s.fsync(out)
                }
            } catch (e: Exception) { s.abandon(); throw e }
            said.value = "دارد نصب می‌شود"
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            s.commit(PendingIntent.getBroadcast(ctx, id, Intent(ctx, InstallReceiver::class.java), flags).intentSender)
        }
    }

    fun result(i: Intent) {
        said.value = when (val status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (ask == null) "نصب نشد" else show(ask) ?: "روی تلویزیون «نصب» را بزن"
            }
            PackageInstaller.STATUS_SUCCESS -> "نصب شد"
            PackageInstaller.STATUS_FAILURE_ABORTED -> "روی تلویزیون لغو شد"
            PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "این فایل برای این باکس نیست"
            PackageInstaller.STATUS_FAILURE_CONFLICT -> "نسخه‌ی نصب‌شده امضای دیگری دارد. اول باید حذف شود."
            PackageInstaller.STATUS_FAILURE_STORAGE -> "حافظه‌ی باکس جا ندارد"
            else -> "نصب نشد (${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: status})"
        }
    }

    private fun follow(url: String): HttpURLConnection {
        var at = URL(url)
        repeat(6) {                                     // HttpURLConnection does not follow from http to https
            val c = at.openConnection() as HttpURLConnection
            c.connectTimeout = 15_000; c.readTimeout = 30_000; c.instanceFollowRedirects = false
            if (c.responseCode !in 300..399) return c
            at = URL(at, c.getHeaderField("Location") ?: return c)
        }
        throw java.io.IOException("redirects")
    }

    companion object {
        private const val RELEASES = "https://github.com/sadrazkh/kashi-tv/releases"

        /** As build.gradle.kts makes it of a version's name. */
        fun codeOf(name: String): Int = name.substringBefore('-').split('.').mapNotNull { it.toIntOrNull() }.fold(0) { a, n -> a * 1000 + n }
    }
}

class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) = Kashi.of(ctx).box.installer.result(intent)
}
