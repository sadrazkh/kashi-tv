package ir.kashi.tv

import android.content.Context
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask

/** What the process has one of: the settings, the paired phones, and what the home screen shows. */
object Kashi {
    const val PORT = 8765

    class Message(val from: String, val text: String)

    val message = MutableStateFlow<Message?>(null)
    val step = MutableStateFlow(VpnKeeper.Step.NOTHING)
    val tiles = MutableStateFlow<List<Tile>>(emptyList())

    @Volatile private var made: Parts? = null

    class Parts(ctx: Context) {
        private val prefs = ctx.getSharedPreferences("kashi", Context.MODE_PRIVATE)

        /** The owner wants the VPN up — kept, so it comes back by itself after a power cut. */
        var vpnWanted: Boolean
            get() = prefs.getBoolean("vpnWanted", false)
            set(v) { prefs.edit().putBoolean("vpnWanted", v).apply() }

        val pairing = Pairing(prefs.getString("devices", null), { prefs.edit().putString("devices", it).apply() })
        val box = AndroidBox(ctx, this)

        fun saveTiles(t: List<Tile>) {
            prefs.edit().putString("tiles", Tile.listJson(t).toString()).apply()
            tiles.value = t
        }

        /** The saved home; the first time, one made of what is installed. */
        fun loadTiles() {
            val saved = prefs.getString("tiles", null)?.let { s -> runCatching { Tile.parseList(JSONArray(s)) }.getOrNull() }
            tiles.value = saved ?: Tile.firstHome(box.launchable())
        }
    }

    fun of(ctx: Context): Parts = made ?: synchronized(this) {
        made ?: Parts(ctx.applicationContext).also { made = it; it.loadTiles() }
    }

    /** IRNetFree's store is read and written on the main thread only. */
    fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        val task = FutureTask(Callable { block() })
        Handler(Looper.getMainLooper()).post(task)
        return try { task.get() } catch (e: ExecutionException) { throw e.cause ?: e }
    }
}
