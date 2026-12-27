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
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** Puts an app on the box: a file from a phone at home, or a download. Android itself asks for the last word on the TV. */
class Installer(private val ctx: Context, private val shell: ShellKeys, private val found: (String) -> Unit, private val show: (Intent) -> String?) {
    /** How it goes, for the phone to show; empty: nothing was asked for yet. */
    val said = MutableStateFlow("")
    private val busy = AtomicBoolean()

    /** Kashi's own newer version, once somebody said yes to it. STOPPED: [said] tells why. */
    enum class Own { NO, GOING, STOPPED }
    val own = MutableStateFlow(Own.NO)
    private fun stopped() { own.compareAndSet(Own.GOING, Own.STOPPED) }
    /** Why it did not work was read: the next question is a fresh one. */
    fun forget() { own.compareAndSet(Own.STOPPED, Own.NO) }

    fun file(apk: InputStream, size: Long): String? {
        begin()?.let { return it }
        own.value = Own.NO
        val install = try { take(apk, size, "از گوشی می‌رسد", false) } catch (e: Exception) { busy.set(false); return "فایل کامل نرسید".also { said.value = it } }
        thread(name = "install") {
            // the phone gets its answer first: with Kashi's own file this process ends on the way
            try { Thread.sleep(1_000); install() } catch (e: Exception) { Log.w("Installer", e); said.value = "نصب نشد" } finally { busy.set(false) }
        }
        return null
    }

    fun url(url: String, quiet: Boolean = false, mine: Boolean = false): String? {
        begin()?.let { return it }
        said.value = "دانلود شروع شد"
        own.value = if (mine) Own.GOING else Own.NO
        thread(name = "install") {
            try {
                val c = follow(url)
                if (c.responseCode != 200) { said.value = "دانلود نشد: ${c.responseCode}"; stopped() }
                else if ((c.contentType ?: "").startsWith("text/")) { said.value = "این نشانی خود فایل نیست، یک صفحه است"; stopped() }
                else c.inputStream.use { take(it, c.contentLengthLong, "دانلود می‌شود", quiet) }.invoke()
            } catch (e: Exception) { said.value = if (mine) "دانلود نشد. اینترنت باکس را نگاه کن و دوباره بزن." else "دانلود نشد. اینترنت باکس یا نشانی را نگاه کن."; stopped() }
            finally { busy.set(false) }
        }
        return null
    }

    /** The newest release of Kashi, when it is newer than this one. */
    fun update(): String? = try {
        val tag = newest()
        if (tag.isEmpty()) "هنوز نسخه‌ی نهایی منتشر نشده" else if (!isNewer(tag, BuildConfig.VERSION_NAME)) "تازه‌ترین نسخه را داری" else url(apkOf(tag), mine = true)
    } catch (e: Exception) { "به گیت‌هاب نرسیدم" }

    /** Whether there is one, for the TV and the phones to ask about. False: not known yet. */
    fun look(): Boolean {
        val tag = try { newest() } catch (e: Exception) { Log.i("Installer", "no word from GitHub: $e"); return false }
        found(tag)
        return true
    }

    /** The same with nobody there to answer a question: where Android would ask one, the phones are told. False: not known yet. */
    fun updateQuietly(): Boolean {
        val tag = try { newest() } catch (e: Exception) { return false }
        if (tag.isEmpty() || !isNewer(tag, BuildConfig.VERSION_NAME)) return true
        if (shell.known || (Build.VERSION.SDK_INT >= 31 && ctx.packageManager.canRequestPackageInstalls())) return url(apkOf(tag), quiet = true) == null
        said.value = NEWER
        return true
    }

    /** The last final release's version; empty: there is none. */
    private fun newest(): String {
        val c = (URL("$RELEASES/latest").openConnection() as HttpURLConnection).apply { instanceFollowRedirects = false; connectTimeout = 10_000; readTimeout = 10_000 }
        val to = try { c.responseCode; c.getHeaderField("Location").orEmpty() } finally { c.disconnect() }
        // a hotel's or a filter's own page leads elsewhere, and is no word about Kashi
        return tagIn(to) ?: throw java.io.IOException("led to: ${to.take(80)}")
    }

    private fun apkOf(tag: String) = "$RELEASES/download/v$tag/kashi-tv-${if (Process.is64Bit()) "arm64-v8a" else "armeabi-v7a"}.apk"

    private fun begin(): String? {
        if (!shell.known && !ctx.packageManager.canRequestPackageInstalls()) {
            show(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")))
            return "روی تلویزیون اجازه‌ی نصب را برای «کاشی» روشن کن و دوباره بزن"
        }
        return if (busy.compareAndSet(false, true)) null else "یک نصب دیگر در راه است"
    }

    /** Takes the whole file; the answer installs it. */
    private fun take(from: InputStream, size: Long, doing: String, quiet: Boolean): () -> Unit {
        // the one place of ours where the shell user may look on every Android (dadb's own way of sending a file takes minutes)
        val apk = if (shell.known) ctx.externalMediaDirs.firstOrNull()?.let { File(it, "install.apk") } else null
        if (apk == null) return write(from, size, doing, quiet)
        val sum = MessageDigest.getInstance("SHA-256")
        try { DigestOutputStream(apk.outputStream(), sum).use { copy(from, it, size, doing) } } catch (e: Exception) { apk.delete(); throw e }
        val hash = sum.digest().joinToString("") { "%02x".format(it) }
        said.value = "دارد نصب می‌شود"
        return {
            try {
                // a box may shut its ADB with each start: then Android's own way, with its question
                if (!byShell(apk, hash)) apk.inputStream().use { write(it, apk.length(), doing, quiet) }.invoke()
            } finally { apk.delete() }
        }
    }

    /**
     * Through the box's own ADB, which asks nothing on the TV. False: it was not even begun.
     * Other apps may write where the file waits, so what is installed is a copy only the shell user has, and the one that was sent.
     */
    private fun byShell(apk: File, hash: String): Boolean {
        val there = "/data/local/tmp/kashi-install.apk"
        // the dots: a line that says nothing for some seconds is taken for a dead one
        val s = runCatching {
            shell.run("(if ! cp '${apk.path}' $there; then echo $NOT_BEGUN; elif [ \"\$(sha256sum < $there | cut -c1-64)\" = $hash ]; then pm install -r $there; else echo changed; fi; rm -f $there) 2>&1 & while kill -0 $! 2>/dev/null; do echo .; sleep 2; done")
        }.onFailure { Log.w("Installer", "no line", it) }.getOrNull() ?: return false
        val out = s.use { it.readAll().output }
        Log.i("Installer", out)
        if (NOT_BEGUN in out) return false
        said.value = when {
            "Success" in out -> "نصب شد"
            "UPDATE_INCOMPATIBLE" in out -> CONFLICT
            "NO_MATCHING_ABIS" in out || "OLDER_SDK" in out -> WRONG_BOX
            "INSUFFICIENT_STORAGE" in out || "No space" in out -> NO_ROOM
            else -> "نصب نشد (${out.replace(Regex("[.\\s]+"), " ").trim().take(120)})"
        }
        stopped()
        return true
    }

    private fun copy(from: InputStream, out: OutputStream, size: Long, doing: String) {
        val b = ByteArray(1 shl 16); var done = 0L
        while (size <= 0 || done < size) {
            val n = from.read(b, 0, if (size > 0) minOf(b.size.toLong(), size - done).toInt() else b.size)
            if (n < 0) break
            out.write(b, 0, n); done += n
            said.value = if (size > 0) "$doing: ${done * 100 / size}٪" else "$doing: ${done / 1_000_000} مگابایت"
        }
        if (size > 0 && done < size) throw java.io.EOFException()
    }

    private fun write(from: InputStream, size: Long, doing: String, quiet: Boolean): () -> Unit {
        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        if (size > 0) params.setSize(size)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)   // for what Kashi installed itself
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            try {
                s.openWrite("app", 0, if (size > 0) size else -1).use { out ->
                    copy(from, out, size, doing)
                    s.fsync(out)
                }
            } catch (e: Exception) { s.abandon(); throw e }
        }
        said.value = "دارد نصب می‌شود"
        return {
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val then = PendingIntent.getBroadcast(ctx, id, Intent(ctx, InstallReceiver::class.java).putExtra(QUIET, quiet), flags)
            installer.openSession(id).use { it.commit(then.intentSender) }
        }
    }

    fun result(i: Intent) {
        said.value = when (val status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (i.getBooleanExtra(QUIET, false)) NEWER.also { ctx.packageManager.packageInstaller.runCatching { abandonSession(i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, 0)) } }
                else if (ask == null) "نصب نشد" else show(ask) ?: "روی تلویزیون «نصب» را بزن"
            }
            PackageInstaller.STATUS_SUCCESS -> "نصب شد"
            PackageInstaller.STATUS_FAILURE_ABORTED -> "روی تلویزیون لغو شد"
            PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> WRONG_BOX
            PackageInstaller.STATUS_FAILURE_CONFLICT -> CONFLICT
            PackageInstaller.STATUS_FAILURE_STORAGE -> NO_ROOM
            else -> "نصب نشد (${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: status})"
        }
        stopped()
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
        private const val QUIET = "quiet"
        private const val NOT_BEGUN = "not-begun"
        private const val NEWER = "نسخه‌ی تازه‌ی کاشی آمده. «به‌روزرسانی کاشی» را بزن."
        private const val WRONG_BOX = "این فایل برای این باکس نیست"
        private const val CONFLICT = "نسخه‌ی نصب‌شده امضای دیگری دارد. اول باید حذف شود."
        private const val NO_ROOM = "حافظه‌ی باکس جا ندارد"

        /** A beta gives way to its own final release, whose code is the same. */
        fun isNewer(tag: String, mine: String): Boolean = codeOf(tag) > codeOf(mine) || (codeOf(tag) == codeOf(mine) && '-' in mine && '-' !in tag)

        /** The version in the address the last release is at; empty: the list of them, there being none; null: this is not GitHub's answer. */
        fun tagIn(address: String): String? = when {
            "/releases/tag/" in address -> address.substringAfter("/releases/tag/").removePrefix("v")
            address.endsWith("/releases") -> ""
            else -> null
        }

        private const val RELEASES = "https://github.com/sadrazkh/kashi-tv/releases"

        /** As build.gradle.kts makes it of a version's name. */
        fun codeOf(name: String): Int = name.substringBefore('-').split('.').mapNotNull { it.toIntOrNull() }.fold(0) { a, n -> a * 1000 + n }
    }
}

class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) = Kashi.of(ctx).box.installer.result(intent)
}
