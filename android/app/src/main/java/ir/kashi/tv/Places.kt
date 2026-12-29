package ir.kashi.tv

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import java.io.File

/** Where files can be: the box's own storage, and every flash or card that is plugged in. */
class Places(private val ctx: Context, private val shell: ShellKeys) {
    /** [root]: all of it. [films]: Kashi's own folder there, which needs no permission; null: it gave none. */
    class Place(val id: String, val name: Words, val root: File, val films: File?) {
        val box get() = id == Films.BOX
        /** Files that are not Kashi's may be taken away there; an old Android lets no app do that on a flash. */
        val write: Boolean get() { if (!writes) writes = root.canWrite(); return writes }
        /** A no is asked again: the permission may have come since. */
        private var writes = false
        override fun equals(other: Any?) = other is Place && other.id == id && other.root == root && other.films == films
        override fun hashCode() = id.hashCode()
    }

    private val storage = ctx.getSystemService(StorageManager::class.java)
    /** The box's own, as it was last seen. */
    private var own: Place? = null
    val now = MutableStateFlow(look())

    fun find(id: String): Place? = now.value.firstOrNull { it.id == id }

    /** Looks again; the flashes that are new since the last time. */
    @Synchronized fun follow(): List<Place> {
        val there = look(); val before = now.value
        if (there != before) now.value = there
        return there.filter { it !in before }
    }

    private fun look(): List<Place> {
        val places = ctx.getExternalFilesDirs(null).filterNotNull().mapNotNull { d ->
            val root = File(d.path.substringBefore("/Android/data/"))
            if (Environment.getExternalStorageState(d) != Environment.MEDIA_MOUNTED) return@mapNotNull null
            val v = storage.getStorageVolume(d)
            if (v == null || v.isPrimary) Place(Films.BOX, Words("حافظه‌ی باکس", "Box storage"), root, File(d, FILMS)) else Place(root.name, nameOf(v), root, File(d, FILMS))
        }.toMutableList()
        // one that Android shows but gives apps no folder on
        if (Build.VERSION.SDK_INT >= 30) for (v in storage.storageVolumes) {
            val root = v.directory ?: continue
            if (!v.isPrimary && v.state == Environment.MEDIA_MOUNTED && places.none { it.root == root }) places += Place(root.name, nameOf(v), root, null)
        }
        // Android may leave its own storage out for a moment, as while a flash goes: the films have not moved for that.
        // Until it is there for the first time, in the first seconds of a start, nothing can be kept: a second folder would part a film in two
        places.firstOrNull { it.box }?.let { own = it } ?: places.add(0, own ?: Place(Films.BOX, Words("حافظه‌ی باکس", "Box storage"), Environment.getExternalStorageDirectory(), null))
        val same = places.groupingBy { it.name }.eachCount()
        var n = 0
        return places.distinctBy { it.id }.sortedByDescending { it.box }.map { p -> if (same[p.name] == 1) p else (++n).let { k -> Place(p.id, Names.both { "${p.name} ${Names.digits(k)}" }, p.root, p.films) } }
    }

    private fun nameOf(v: StorageVolume): Words = if (Regex("\\bSD\\b", RegexOption.IGNORE_CASE).containsMatchIn(v.getDescription(ctx) ?: "")) Words("کارت حافظه", "Memory card") else Words("فلش", "USB drive")

    /** Kashi may see the files that are not its own. */
    fun may(): Boolean = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
        else ctx.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    @Volatile private var asked = 0L
    /** The same by the box's own ADB, which asks nothing; not for the main thread. */
    fun allow(): Boolean {
        if (may()) return true
        val now = SystemClock.elapsedRealtime()
        if (!shell.known || (asked != 0L && now - asked < 60_000)) return false
        asked = now
        for (c in permissions(ctx.packageName)) shell.output(c, 8)
        Log.i("Places", "allowed by the shell: ${may()}")
        return may()
    }

    /** A flash formatted as most are takes no file from 4 GB on. */
    fun tooLarge(p: Place, size: Long): Boolean = !p.box && size >= 4_294_967_295 && runCatching {
        File("/proc/mounts").readLines().any { l -> l.split(' ').let { it.size > 2 && it[1].endsWith("/${p.root.name}") && it[2] == "vfat" } }
    }.getOrDefault(false)

    companion object {
        private const val FILMS = "films"

        fun permissions(pkg: String): List<String> = if (Build.VERSION.SDK_INT >= 30) listOf("appops set $pkg MANAGE_EXTERNAL_STORAGE allow")
            else listOf("pm grant $pkg android.permission.READ_EXTERNAL_STORAGE", "pm grant $pkg android.permission.WRITE_EXTERNAL_STORAGE")
    }
}
