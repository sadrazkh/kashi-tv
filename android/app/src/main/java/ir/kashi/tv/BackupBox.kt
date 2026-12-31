package ir.kashi.tv

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import android.icu.text.SimpleDateFormat
import android.icu.util.ULocale
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.channels.FileLock
import java.util.Date
import kotlin.concurrent.thread

/**
 * The box's own backup, and a box made of one (docs/api.md). One at a time lies in Kashi's own storage, made or being received,
 * for ten minutes after a phone last asked for it and never over a start. What is opened waits beside it; [restore] puts it where
 * the next start finds it, and [arrive] takes it before anything of Kashi has read a setting.
 */
class BackupBox(private val ctx: Context, private val parts: Kashi.Parts) : Backup {
    private val dir = File(ctx.filesDir, DIR)
    private val made = File(dir, "made")
    private val coming = File(dir, "coming")
    private val opened = File(dir, "opened")
    private val prefs = ctx.getSharedPreferences("kashi", Context.MODE_PRIVATE)
    /** Of the one that is coming; 0: none is. */
    private var size = 0L
    private var asked = 0L
    private var watch: Thread? = null
    /** The answer, once the box is on its way to be another one. */
    @Volatile private var done: JSONObject? = null
    val leaves get() = done != null
    private var lock: FileLock? = null

    override fun about(): JSONObject = photos().let { p -> JSONObject().put("at", prefs.getLong("backupAt", 0)).put("photos", p.size).put("size", p.sumOf { it.length() }) }

    private fun photos() = parts.photos.files().filter { it.length() in 1..BackupWhat.MAX_PHOTO }

    @Synchronized override fun make(photos: Boolean): JSONObject {
        if (done != null) return no(SOON)
        clear()
        val pictures = if (photos) photos() else emptyList()
        if (ctx.filesDir.usableSpace < pictures.sumOf { it.length() } + ROOM) return no(if (photos) tx("$FULL یا عکس‌ها را بردار.", "$FULL Or leave out the photos.") else FULL)
        return trying {
            dir.mkdirs()
            val at = parts.clock.ms(); val code = BackupFile.newCode()
            val files = LinkedHashMap<String, File>()
            for (name in listOf(BackupWhat.PEM, BackupWhat.PLAYLIST)) home(ctx, name).let { if (it.length() > 0) files[name] = it }
            for (p in pictures) files[BackupWhat.PHOTOS + p.name] = p
            val what = BackupWhat.of(BuildConfig.VERSION_NAME, at, Build.MODEL, remembered(), apps(), files)
            BackupFile.Out(coming.outputStream(), code).use { BackupWhat.write(it, what, files.values) }
            if (!coming.renameTo(made)) throw IOException()
            prefs.edit().putLong("backupAt", at).apply()
            keep()
            val day = SimpleDateFormat("yyyy-MM-dd", ULocale("en@calendar=persian")).format(Date(at))
            JSONObject().put("name", "kashi-$day.kashi").put("size", made.length()).put("code", code)
        }
    }

    /** All that is kept in files of preferences, by file. */
    private fun remembered(): Map<String, Map<String, *>> {
        val all = names(ctx).filterNot { BackupWhat.stays(it) }.associateWith { name -> Kashi.onMain { HashMap<String, Any?>(open(ctx, name).all) } }
        // a home nobody ever changed is made anew at each start, of what is installed: on the other box that would be another one
        all["kashi"]?.put("tiles", Tile.listJson(Kashi.tiles.value).toString())
        // a server on trial is not the one that works
        parts.vpnBack?.let { all["irnetfree"]?.put("selection", it) }
        return all
    }

    /** What was put on this box by somebody, and what is on its home. */
    private fun apps(): List<Pair<String, String>> {
        val home = Kashi.tiles.value.filter { it.kind == Tile.APP }.map { it.target }
        return (Kashi.apps.value ?: parts.box.launchable()).filter { (pkg, _) -> pkg != LiveWay.PKG && !(pkg == FilmApp.PKG && parts.filmApp.given) && (pkg in home ||
            runCatching { ctx.packageManager.getApplicationInfo(pkg, 0).flags and ApplicationInfo.FLAG_SYSTEM == 0 }.getOrDefault(false)) }
    }

    @Synchronized override fun take(at: Long): ByteArray? {
        val all = made.length()
        if (at >= all) return null
        keep()
        return RandomAccessFile(made, "r").use { f -> f.seek(at); ByteArray(minOf(Api.PIECE.toLong(), all - at).toInt()).also(f::readFully) }
    }

    @Synchronized override fun begin(size: Long): String? {
        if (done != null) return SOON
        clear()
        if (size > ctx.filesDir.usableSpace / 2 - ROOM) return FULL                 // it is here twice: as it came, and opened
        this.size = size
        dir.mkdirs(); coming.createNewFile(); keep()
        return null
    }

    @Synchronized override fun piece(at: Long, b: ByteArray): JSONObject {
        if (size == 0L || !coming.exists()) return no(GONE).put("gone", true)
        keep()
        val got = coming.length()
        if (at == got) {
            if (b.size > size - got) return no(tx("این فایل عوض شده. دوباره انتخابش کن.", "This file has changed. Choose it again."))
            try { FileOutputStream(coming, true).use { it.write(b) } } catch (e: IOException) { clear(); return no(FULL) }
        }
        return JSONObject().put("got", coming.length())
    }

    @Synchronized override fun open(code: String): JSONObject {
        if (done != null) return no(SOON)
        if (size == 0L || coming.length() != size) return no(GONE).put("gone", true)
        return trying {
            val next = File(dir, "opening")
            opened.deleteRecursively(); next.deleteRecursively(); next.mkdirs()
            val what = coming.inputStream().use { BackupWhat.read(BackupFile.In(it, size, BackupFile.digits(code)), next, BuildConfig.VERSION_NAME) }
            if (!next.renameTo(opened)) throw IOException()
            BackupWhat.about(what, (Kashi.apps.value ?: parts.box.launchable()).map { it.first }.toSet()).put("print", print())
        }.also { keep() }
    }

    /** What the box is known by afterwards. One that had none yet leaves this one's. */
    private fun print(): String = File(opened, BackupWhat.PEM).takeIf { it.exists() }?.let { BackupWhat.print(it.readBytes()) } ?: parts.link.print.orEmpty()

    @Synchronized override fun restore(by: Pairing.Device): JSONObject {
        done?.let { return it }
        if (!opened.exists()) return no(GONE).put("gone", true)
        return trying {
            // held until this process is no more: what of Kashi starts meanwhile waits at arrive()
            lock = RandomAccessFile(File(ctx.filesDir, LOCK), "rw").channel.lock()
            try {
                val f = File(opened, BackupWhat.WHAT); val what = JSONObject(f.readText())
                BackupWhat.keep(what, by); BackupWhat.put(f, what)
                val answer = JSONObject().put("print", print())
                File(dir, READY).deleteRecursively()
                if (!opened.renameTo(File(dir, READY))) throw IOException()
                done = answer
            } catch (e: Exception) { lock?.channel()?.close(); throw e }
            leave()
            done!!
        }
    }

    private fun leave() = thread(name = "restored") {
        Thread.sleep(1_500)                                     // the answer is on its way
        // or Android would start it again by itself, wanted or not
        thread { runCatching { parts.box.vpn(false) } }
        // the relay will never hear of this box by its old name again, and is not to miss it
        thread { runCatching { parts.care.heard(Intent.ACTION_SHUTDOWN) } }
        Thread.sleep(2_000)
        // Android starts a service like ours again; where a box does not, this does
        runCatching {
            val alarms = ctx.getSystemService(AlarmManager::class.java); val at = SystemClock.elapsedRealtime() + 10_000
            val wake = PendingIntent.getBroadcast(ctx, 0, Intent(BootReceiver.RESTORED, null, ctx, BootReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
            try { alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, wake) }
            catch (e: SecurityException) { alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, wake) }
        }
        runCatching {
            ctx.getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty()
                .filter { it.uid == Process.myUid() && it.pid != Process.myPid() }.forEach { Process.killProcess(it.pid) }
        }
        Process.killProcess(Process.myPid())
    }

    /** From now on it has its ten minutes again. */
    private fun keep() {
        asked = SystemClock.elapsedRealtime()
        if (watch != null) return
        watch = thread(name = "backup", isDaemon = true) {
            var on = true
            while (on) {
                Thread.sleep(15_000)
                synchronized(this) { if (done != null || SystemClock.elapsedRealtime() - asked > KEPT) { if (done == null) clear(); watch = null; on = false } }
            }
        }
    }

    private fun clear() { size = 0; for (f in listOf(made, coming, opened, File(dir, "opening"))) f.deleteRecursively() }

    private fun no(text: String) = JSONObject().put("error", text)
    private fun trying(f: () -> JSONObject): JSONObject = try { f() } catch (e: BackupFile.Trouble) { no(e.message) } catch (e: Throwable) {
        Log.w(TAG, "backup: ${e.javaClass.name}")               // and no more: what it says may quote a key
        no(tx("نشد. کمی بعد دوباره بزن.", "That didn’t work. Try again in a moment."))
    }

    companion object {
        private const val TAG = "Kashi"
        private const val DIR = "backup"
        private const val LOCK = "backup.lock"
        /** Checked, whole, and to be taken by the next start. */
        private const val READY = "ready"
        private const val TAKEN = "taken"
        private const val KEPT = 600_000L
        /** What is left free on the box. An old one is often nearly full, and without the photos this takes next to nothing. */
        private const val ROOM = 50_000_000L
        // said at once, to the phone that asks
        private val FULL get() = tx("حافظه‌ی باکس پر است. چیزی را پاک کن و دوباره بزن.", "The box’s storage is full. Delete something and try again.")
        private val GONE get() = tx("این فایل دیگر روی باکس نیست. دوباره انتخابش کن.", "This file is no longer on the box. Choose it again.")
        private val SOON get() = tx("باکس دارد از نو بالا می‌آید. کمی صبر کن.", "The box is starting again. Wait a moment.")

        private fun home(ctx: Context, name: String) = File(if (name == BackupWhat.PLAYLIST) ctx.noBackupFilesDir else ctx.filesDir, name)
        private fun names(ctx: Context): Set<String> = File(ctx.dataDir, "shared_prefs").list().orEmpty()
            .mapNotNull { Regex("(.+)\\.xml(\\.bak)?").matchEntire(it)?.groupValues?.get(1) }.toSet()
        /** The live TV writes its own from another process: read anew when the file is another one. */
        @Suppress("DEPRECATION")
        private fun open(ctx: Context, name: String): SharedPreferences = ctx.getSharedPreferences(name, Context.MODE_MULTI_PROCESS)

        /**
         * At the very start of each process of Kashi. A box that is to be another one becomes it here, from the beginning again if
         * the power went in the middle: every step may be done twice. [own]: Kashi's own process, not the live TV's.
         */
        fun arrive(ctx: Context, own: Boolean) {
            val dir = File(ctx.filesDir, DIR); val ready = File(dir, READY)
            if (!dir.exists()) return
            runCatching {
                if (ready.exists()) RandomAccessFile(File(ctx.filesDir, LOCK), "rw").use { f ->
                    f.channel.lock()                            // until it is closed
                    if (ready.exists()) { place(ctx, ready); File(dir, TAKEN).deleteRecursively(); if (!ready.renameTo(File(dir, TAKEN))) throw IOException() }
                }
                if (own) for (f in dir.listFiles().orEmpty()) if (f.name != READY && f.name != TAKEN) f.deleteRecursively()
            }.onFailure { Log.w(TAG, "backup: ${it.javaClass.name}") }
        }

        private fun place(ctx: Context, from: File) {
            val what = JSONObject(File(from, BackupWhat.WHAT).readText())
            val theirs = BackupWhat.prefs(what)
            for (name in theirs.keys + names(ctx)) if (!BackupWhat.stays(name)) {
                val prefs = ctx.getSharedPreferences(name, Context.MODE_PRIVATE)
                val e = prefs.edit().clear()
                for ((k, v) in BackupWhat.placed(name, prefs.all, theirs[name])) put(e, k, v)
                // as after an update, Kashi comes to the front; and this backup is the last one the box has
                if (name == "kashi") e.putBoolean("inFront", true).putLong("backupAt", what.getLong("at"))
                if (!e.commit()) throw IOException()
            }
            // each moves in one step: one that is not here was moved before the power went
            val files = what.getJSONArray("files").let { a -> (0 until a.length()).map { a.getJSONArray(it).getString(0) } }
            for (name in files) File(from, name).let { if (it.exists() && !it.renameTo(home(ctx, name).also { to -> to.parentFile?.mkdirs() })) throw IOException() }
            if (BackupWhat.PLAYLIST !in files) home(ctx, BackupWhat.PLAYLIST).delete()
            File(ctx.filesDir, "youtube.json").delete()         // what this box's own channels said last
            File(ctx.filesDir, "archive.json").delete()         // and its archive: read anew from the address that came back
        }

        @Suppress("UNCHECKED_CAST")
        private fun put(e: SharedPreferences.Editor, k: String, v: Any?) {
            when (v) {
                is String -> e.putString(k, v)
                is Boolean -> e.putBoolean(k, v)
                is Int -> e.putInt(k, v)
                is Long -> e.putLong(k, v)
                is Float -> e.putFloat(k, v)
                is Set<*> -> e.putStringSet(k, v as Set<String>)
            }
        }

        /** Once after that, in Kashi's own process: it is another box since the last start. */
        fun arrived(ctx: Context): Boolean = File(ctx.filesDir, "$DIR/$TAKEN").let { it.exists() && it.deleteRecursively() }
    }
}
