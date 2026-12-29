package ir.kashi.tv

import android.os.Build
import android.os.SystemClock
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.TimeZone
import kotlin.concurrent.thread
import kotlin.math.abs

/** Two clocks no further apart than this tell the same time. */
private const val SAME = 30_000L

/**
 * Kashi's own clock: a phone may set it right where the box's is wrong. Many boxes have no battery for
 * theirs: after a power cut they wake in the past, and in Iran the time servers are often not reached.
 * [boot] is another one for each start of the box, [elapsed] the ms since this one. A phone's time is good until the next.
 */
class BoxClock(stored: String?, private val save: (String) -> Unit, private val boot: Int, private val elapsed: () -> Long,
               private val system: () -> Long = System::currentTimeMillis, private val systemZone: () -> String = { TimeZone.getDefault().id }) {
    /** What a phone said the time was, and [elapsed] at that moment. */
    private var told: Pair<Long, Long>? = null
    private var chosen: String? = null

    init {
        val o = runCatching { JSONObject(stored ?: "{}") }.getOrDefault(JSONObject())
        chosen = o.optString("zone").takeIf { it in ZoneId.getAvailableZoneIds() }
        val at = o.optLong("at", Long.MAX_VALUE)
        if (o.optInt("boot", -1) == boot && at <= elapsed() && o.optLong("now") in PLAUSIBLE) told = o.optLong("now") to at
    }

    @Synchronized fun ms(): Long {
        val own = system()
        val (now, at) = told ?: return own
        val ms = now + elapsed() - at
        if (abs(ms - own) > SAME) return ms
        told = null; write()                                    // the box's own was set meanwhile
        return own
    }

    /** Iran has had no summer time since 2022; an Android from before still puts its clock forward in spring. */
    val zone: ZoneId get() = name().let { if (it == "Asia/Tehran" || it == "Iran") ZoneOffset.ofHoursMinutes(3, 30) else runCatching { ZoneId.of(it) }.getOrDefault(ZoneOffset.UTC) }

    /** False, and nothing changes: not a time, or not a zone. */
    @Synchronized fun set(now: Long?, zone: String?): Boolean {
        if (now != null && now !in PLAUSIBLE || zone != null && zone !in ZoneId.getAvailableZoneIds()) return false
        if (now != null) told = if (abs(now - system()) > SAME) now to elapsed() else null
        if (zone != null) chosen = zone
        write()
        return true
    }

    fun json(): JSONObject = ms().let { now ->
        JSONObject().put("now", now).put("zone", name()).put("offset", zone.rules.getOffset(Instant.ofEpochMilli(now)).totalSeconds / 60)
    }

    @Synchronized private fun name(): String = chosen ?: systemZone()
    private fun write() = save(JSONObject().put("zone", chosen).put("boot", boot).put("now", told?.first).put("at", told?.second).toString())

    private companion object {
        /** 2025 to 2100. */
        val PLAUSIBLE = 1_735_689_600_000L..4_102_444_800_000L
    }
}

/**
 * The box's own clock too, so that other apps and the VPN's TLS are right: by `cmd alarm`, which there is
 * from Android 9 on, when the shell user was also given the permissions for it. Best effort, returns at once.
 */
class SystemTime(private val shell: ShellKeys) {
    fun apply(now: Long?, zone: String?) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || !shell.known) return
        val from = SystemClock.elapsedRealtime()
        thread(name = "clock") {
            // Android takes a name it does not know for GMT. And with "automatic" on it would put its own back
            if (zone != null && zone in TimeZone.getAvailableIDs()) shell.output("settings put global auto_time_zone 0; cmd alarm set-timezone $zone", 8)
            if (now != null) {
                val ms = now + SystemClock.elapsedRealtime() - from
                if (abs(ms - System.currentTimeMillis()) > SAME) shell.output("cmd alarm set-time $ms", 8)
            }
        }
    }
}
