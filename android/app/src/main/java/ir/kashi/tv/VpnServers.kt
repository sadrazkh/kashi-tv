package ir.kashi.tv

import android.content.Context
import android.net.Uri
import android.net.VpnService
import android.os.SystemClock
import android.util.Log
import android.widget.Toast
import com.irnetfree.vpn.core.DeepLink
import com.irnetfree.vpn.core.Fastest
import com.irnetfree.vpn.core.I18n
import com.irnetfree.vpn.core.LinkParser
import com.irnetfree.vpn.core.LocalProxyAuth
import com.irnetfree.vpn.core.ServerConfig
import com.irnetfree.vpn.core.Store
import com.irnetfree.vpn.core.SubRefresh
import com.irnetfree.vpn.core.Subscription
import com.irnetfree.vpn.core.Subscriptions
import com.irnetfree.vpn.core.newId
import com.irnetfree.vpn.net.Diagnostics
import com.irnetfree.vpn.vpn.ConnState
import com.irnetfree.vpn.vpn.SubFetch
import com.irnetfree.vpn.vpn.VpnState
import com.irnetfree.vpn.vpn.XrayTester
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * The VPN's servers for the phones (docs/api.md). The store is IRNetFree's, and as there it is touched on the main
 * thread alone: so is what stands in this class, which needs no other lock. Names go out through [Discreet].
 */
class VpnServers(private val ctx: Context, private val parts: Kashi.Parts) : Servers {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, e -> Log.w(TAG, "servers", e) })
    private val store get() = Store.get(ctx)
    private val now get() = SystemClock.elapsedRealtime()
    private val trials = Trials(parts.vpnBack) { parts.vpnBack = it }
    private val own = Own(parts.vpnOwn) { parts.vpnOwn = it }

    /** The last measuring, by the server's id: ms, -1 for no answer. The handshake's, as only few are tried with more than that. */
    private val marks = ConcurrentHashMap<String, Long>()
    private class Finding(val of: Int, val only: Boolean) { @Volatile var done = 0; var job: Job? = null }
    private var finding: Finding? = null
    /** The subscriptions that are being fetched. */
    private val busy = HashSet<String>()
    private var changes = 0
    private var said: Words? = null; private var saidAt = 0L

    /** When it came up, by the clock that runs on while the box puts its wrong time right. */
    @Volatile private var upAt = 0L
    /** The last connection never came to be. */
    @Volatile private var failed = false
    init {
        scope.launch { VpnState.connectedSince.collect { upAt = if (it > 0) now else 0 } }
        scope.launch { VpnState.state.collect { if (it != ConnState.CONNECTING) failed = it == ConnState.ERROR } }
    }

    /** A server is on trial: nobody else is to connect. */
    val trying get() = trials.on != null

    // ---- what the phones see

    override fun now(): JSONObject = Kashi.onMain {
        look()
        val up = VpnState.state.value == ConnState.CONNECTED; val chosen = if (store.selectionResolves()) shown(store.selection) else null
        fun put(id: String, s: Discreet.Shown) = JSONObject().put("id", id).put("name", s.name).put("country", s.country)
        JSONObject().put("on", parts.vpnWanted).put("state", VpnState.state.value.name.lowercase())
            .put("up", if (up && upAt > 0) now - upAt else 0L)
            .put("country", if (up) VpnState.exit.value.info?.countryCode.orEmpty().ifEmpty { chosen?.country.orEmpty() } else "")
            .put("works", (if (up) works() else null) ?: JSONObject.NULL)
            .put("chosen", chosen?.let { put(store.selection, it) } ?: JSONObject.NULL)
            .put("trying", trials.on?.let { put(it.id, shown(it.id)).put("left", (it.left(now) + 999) / 1000) } ?: JSONObject.NULL)
            .put("finding", finding?.let { JSONObject().put("done", it.done).put("of", it.of).put("only", it.only) } ?: JSONObject.NULL)
            .put("last", own.last.takeIf { it != store.selection && store.serverById(it) != null }?.let { put(it, shown(it)) } ?: JSONObject.NULL).put("self", own.self)
            .put("busy", busy.isNotEmpty()).put("said", if (now - saidAt < SAID_MS) said?.toString().orEmpty() else "").put("n", n())
    }

    /** The store's own count of its changes begins anew with the process, so that is in it too. */
    private fun n(): Int = listOf(began, store.servers.rev, store.subs.toList(), changes).hashCode()
    private val began = System.currentTimeMillis()

    override fun list(): JSONObject {
        val (servers, subs, n) = Kashi.onMain { Triple(store.servers.toList(), store.subs.toList(), n()) }
        val (stars, names) = Kashi.onMain { own.stars() to (servers.map { it.id } + subs.map { it.id }).mapNotNull { id -> own.name(id)?.let { id to it } }.toMap() }
        return JSONObject().put("n", n)
            .put("servers", JSONArray(servers.mapIndexed { i, s -> Discreet.server(s.name, s.address, i + 1).let { JSONObject().put("id", s.id).put("name", names[s.id] ?: it.name).put("country", it.country) }
                .put("ms", marks[s.id] ?: JSONObject.NULL).put("sub", s.subId.orEmpty()).put("fav", s.id in stars) }))
            .put("subs", JSONArray(subs.mapIndexed { i, s -> JSONObject().put("id", s.id).put("name", names[s.id] ?: Discreet.sub(s.name, i + 1)).put("count", servers.count { it.subId == s.id })
                .put("used", s.upload + s.download).put("total", s.total).put("until", s.expire * 1000).put("at", s.lastUpdated).put("failed", s.lastError.isNotEmpty()) }))
    }

    /** A selection by its name: a server's, or that of a chain or a group made on the TV. */
    private fun shown(id: String): Discreet.Shown {
        val at = store.servers.indexOfFirst { it.id == id }
        if (at >= 0) return store.servers[at].let { Discreet.server(it.name, it.address, at + 1) }.let { s -> own.name(id)?.let { s.copy(name = it) } ?: s }
        val name = if (id != store.selection || id == Store.POOL_ID) "" else Discreet.text(store.selectionLabel()).dropWhile { !it.isLetterOrDigit() }
        return Discreet.Shown(name.ifEmpty { tx("چند سرور با هم", "Several servers together") }, "")
    }
    /** What is connected, by the name IRNetFree gives it, as [VpnState.lastError] is its word about it. */
    fun label(): String = Kashi.onMain {
        val name = VpnState.label.value; val at = store.servers.indexOfFirst { it.name == name }
        if (name.isEmpty()) "" else store.servers.getOrNull(at)?.let { own.name(it.id) } ?: Discreet.label(name, store.servers.getOrNull(at)?.address.orEmpty(), at + 1)
    }
    /** For a sentence. Set apart, so that a name in Latin letters does not turn it around. */
    private fun name(id: String) = tx("«\u2068${shown(id).name}\u2069»", "“\u2068${shown(id).name}\u2069”")
    private fun say(text: Words?) { said = text; saidAt = now }
    /** With a name in it: each language says those its own way, and it is read by phones of both. */
    private fun say(text: () -> String) { say(both(text)) }
    private fun both(text: () -> String) = Words(Tongue.speaking(Tongue.FA, text), Tongue.speaking(Tongue.EN, text))

    // ---- whether something goes through, and where it comes out

    /** What was found here about the connection [session], good until IRNetFree has a newer word ([health]). [where]: where it comes out was asked, too. */
    private class Found(val session: Long, val health: VpnState.Health?, val ok: Boolean, val at: Long, val where: Boolean)
    private var found: Found? = null
    private var looking = false

    private fun works(): Boolean? = VpnState.health.value.let { h -> Trials.works(found?.takeIf { it.session == VpnState.exit.value.session && it.health === h }?.ok, h?.ok, h != null && h.text in STALLED) }
    /** That nothing goes through is known, and not from some time ago. */
    private fun dead() = works() == false && now - (found?.at ?: 0L) < 60_000

    /** A round trip through the door the running tunnel has for this very process, which is outside of it. */
    private fun carries(ms: Long): Boolean = Diagnostics.httpLatency(LocalProxyAuth.activePort ?: Kashi.onMain { store.settings.socksPort }, timeout = ms.toInt(), fresh = true) >= 0

    /** Only while a phone asks, which it does with the VPN's page open: once a minute, and where it comes out once for each connection. */
    private fun look() {
        val session = VpnState.exit.value.session; val last = found
        if (VpnState.state.value != ConnState.CONNECTED || trying || looking) return
        if (last != null && last.session == session && last.health === VpnState.health.value && last.where && now - last.at < (if (last.ok) 60_000 else 15_000)) return
        looking = true
        scope.launch {
            try {
                val ok = carries(8_000) || carries(8_000)
                Kashi.onMain { if (session == VpnState.exit.value.session) found = Found(session, VpnState.health.value, ok, now, true) }
                if (!ok || VpnState.exit.value.info != null) return@launch
                VpnState.setExit(session, Diagnostics.ipInfo(LocalProxyAuth.activePort ?: return@launch) { session == VpnState.exit.value.session })
            } finally { Kashi.onMain { looking = false } }
        }
    }

    // ---- choosing, with a way back

    override fun choose(id: String): String? = Kashi.onMain {
        if (store.serverById(id) == null) return@onMain tx("این سرور پیدا نشد", "Server not found")
        endFinding(); take(id, false)?.toString()
    }

    private fun take(id: String, found: Boolean): Words? {
        val was = if (store.selectionResolves()) store.selection else ""
        val up = VpnState.state.value == ConnState.CONNECTED
        if (!AndroidBox.hasNetwork(ctx)) return OFFLINE
        if (id == was && up && !dead() && !trying) { say { if (found) tx("همین ${name(id)} از همه سریع‌تر است.", "This one, ${name(id)}, is the fastest.") else tx("همین حالا به ${name(id)} وصل است.", "It is already connected to ${name(id)}.") }; return null }
        val t = trials.begin(id, was, if (up) !dead() else !failed, found, now)
        store.saveSelection(id); parts.vpnWanted = true; say(null)
        if (VpnService.prepare(ctx) != null) { trials.over(); return parts.box.askConsent() ?: AndroidBox.CONSENT }
        parts.box.connect()?.let { Log.w(TAG, "a server: $it") }
        scope.launch {
            // the keeper stands aside while one is on trial: it must come to an end
            try { while (trials.on === t) { delay(500); follow(t) } } finally { Kashi.onMain { if (trials.on === t) trials.over() } }
        }
        return null
    }

    private fun follow(t: Trials.Trial) {
        fun up() = VpnState.state.value == ConnState.CONNECTED
        val session = VpnState.exit.value.session
        val through = up() && (VpnState.health.value?.ok == true || carries(t.left(now).coerceIn(1_000, 6_000)))
        Kashi.onMain {
            if (trials.on !== t) return@onMain
            when (trials.next(store.selection, through && up() && session == VpnState.exit.value.session, VpnState.state.value == ConnState.ERROR, now)) {
                Trials.Step.WAIT -> return@onMain
                Trials.Step.LEFT -> {}
                Trials.Step.PROVED -> {
                    if ((marks[t.id] ?: 0L) < 0L) marks.remove(t.id)
                    found = Found(session, VpnState.health.value, true, now, false)
                    t.back?.let { own.last = it }
                    say { if (t.found) tx("${name(t.id)} از همه سریع‌تر بود. به آن وصل شدم.", "${name(t.id)} was the fastest. Connected to it.") else tx("به ${name(t.id)} وصل شدم.", "Connected to ${name(t.id)}.") }
                }
                else -> {
                    marks[t.id] = -1L
                    if (goBack(t.back)) { say { tx("${name(t.id)} جواب نداد. به ${name(store.selection)} برگشتم.", "${name(t.id)} didn’t answer. I went back to ${name(store.selection)}.") }; parts.box.connect() }
                    else say { tx("${name(t.id)} جواب نداد. سرور دیگری را انتخاب کن.", "${name(t.id)} didn’t answer. Choose another server.") }
                }
            }
            changes++; trials.over()
        }
    }

    /** Selects what was there before; false: there is none any more. */
    private fun goBack(back: String?): Boolean {
        val tried = store.selection
        if (back == null) return false
        store.saveSelection(back)
        if (store.selectionResolves()) return true
        store.saveSelection(tried); return false
    }

    /** The VPN is turned off: nothing goes on behind that, and what nobody has seen working is not left chosen. */
    fun stop() = Kashi.onMain { endFinding(); trials.on?.let { goBack(it.back); trials.over(); say(null) } }

    /** At the start, before anything connects: the power went while a server was on trial. */
    fun comeBack() = Kashi.onMain {
        if (trying || trials.kept == null) return@onMain
        val tried = store.selection
        if (goBack(trials.kept)) { say { tx("وسط امتحان ${name(tried)} باکس خاموش شد. به ${name(store.selection)} برگشتم.", "The box went off while ${name(tried)} was being tried. I went back to ${name(store.selection)}.") }; if (VpnState.isActive) parts.box.connect() }
        trials.over()
    }

    // ---- the fastest, found as IRNetFree finds it (AppWork.pickFastest, which is its own)

    override fun fastest(of: List<String>, only: Boolean): String? = find(of, only, false)

    /** [self]: nobody asked for it, and perhaps the whole line is cut: then none of them is called dead for it. */
    private fun find(of: List<String>, only: Boolean, self: Boolean): String? = Kashi.onMain {
        val these = of.toHashSet(); val all = store.servers.filter { these.isEmpty() || it.id in these }
        if (finding != null) return@onMain null
        if (all.isEmpty()) return@onMain tx("هنوز سروری نیست", "There is no server yet")
        if (!AndroidBox.hasNetwork(ctx)) return@onMain OFFLINE.toString()
        val f = Finding(all.size, only); finding = f; say(null)
        f.job = scope.launch {
            val best = try { measure(all, f) } catch (e: CancellationException) { throw e } catch (e: Exception) { Log.w(TAG, "the fastest", e); null }
            Kashi.onMain {
                if (finding !== f) return@onMain
                finding = null; changes++
                when {
                    best == null && self -> all.forEach { marks.remove(it.id) }
                    best == null -> say { if (these.isEmpty()) tx("هیچ‌کدام از سرورها جواب نداد. چیزی عوض نشد.", "None of the servers answered. Nothing was changed.") else tx("هیچ‌کدام از این سرورها جواب نداد. چیزی عوض نشد.", "None of these servers answered. Nothing was changed.") }
                    only -> if (store.serverById(best.id) != null) say { if (best.id == store.selection) tx("همین ${name(best.id)} از همه سریع‌تر است.", "This one, ${name(best.id)}, is the fastest.") else tx("از این‌ها ${name(best.id)} از همه سریع‌تر است. رویش بزن تا وصل شود.", "Of these ${name(best.id)} is the fastest. Tap it to connect.") } else {}
                    store.serverById(best.id) != null -> take(best.id, true)?.let { say(it) }
                    else -> {}                              // taken away while it was measured
                }
            }
        }
        null
    }

    private fun endFinding() { finding?.job?.cancel(); finding = null }

    private suspend fun measure(all: List<ServerConfig>, f: Finding): Fastest.Measured? = coroutineScope {
        val byId = all.associateBy { it.id }
        suspend fun real(id: String, ms: Int): Long { currentCoroutineContext().ensureActive(); return XrayTester.coreLock.withLock { XrayTester.realDelay(ctx, byId.getValue(id), ms) } }
        val (udp, tcp) = all.partition { Fastest.udpOnly(it) }
        val met = tcp.chunked(8).flatMap { part ->
            part.map { s -> async { Fastest.Measured(s.id, tcp = Diagnostics.tcpPing(s.address, s.port, 3_000)) } }.awaitAll()
                .onEach { marks[it.id] = it.tcp ?: -1L }.also { f.done += part.size }
        }
        val byUdp = Fastest.measureUdp(udp.map { it.id }, now = { SystemClock.elapsedRealtime() }) { _, id -> real(id, Fastest.UDP_TIMEOUT_MS).also { marks[id] = it; f.done++ } }
        f.done = f.of
        val tried = Fastest.walk(met, maxTries = if (byUdp.any { (it.real ?: -1L) >= 0L }) Fastest.SHORTLIST else Fastest.MAX_TRIES) { _, m -> real(m.id, 5_000).also { if (it < 0L) marks[m.id] = -1L } }
        Fastest.pick(tried + byUdp)
    }

    // ---- another one by itself, where nobody is there to choose

    private val restless = Restless()

    /** Asked twice a minute. It takes the same way as a phone's «the fastest», with the same way back: first among the favourites, then among all. */
    suspend fun watchOver() {
        val (session, up) = Kashi.onMain {
            if (!own.self || !parts.vpnWanted || trying || finding != null || busy.isNotEmpty() || VpnService.prepare(ctx) != null) null
            else VpnState.exit.value.session to (VpnState.state.value == ConnState.CONNECTED)
        } ?: return
        if (!AndroidBox.hasNetwork(ctx) || System.currentTimeMillis() < BuildConfig.BUILT_AT) return
        val ok = up && (carries(8_000) || carries(8_000))
        Kashi.onMain {
            if (trying || finding != null || session != VpnState.exit.value.session) return@onMain
            if (up) found = Found(session, VpnState.health.value, ok, now, found?.takeIf { it.session == session }?.where == true)
            if (!restless.next(ok, now)) return@onMain
            val stars = own.stars().filter { store.serverById(it) != null }
            find(if (restless.tries % 2 == 1 && stars.size > 1) stars else emptyList(), only = false, self = true)?.let { Log.w(TAG, "another server: $it") }
            Unit
        }
    }

    // ---- the family's own word about them

    override fun favourite(id: String, on: Boolean): String? = Kashi.onMain {
        if (store.serverById(id) == null) return@onMain tx("این سرور پیدا نشد", "Server not found")
        own.star(id, on); changes++; null
    }

    override fun name(id: String, sub: String, name: String): String? = Kashi.onMain {
        val shown = Discreet.text(name).take(60).trim()
        when {
            id.isNotEmpty() && store.serverById(id) == null -> tx("این سرور پیدا نشد", "Server not found")
            sub.isNotEmpty() && store.subs.none { it.id == sub } -> tx("این اشتراک پیدا نشد", "Subscription not found")
            name.isNotEmpty() && shown.none { it.isLetterOrDigit() } -> tx("این اسم نمی‌شود. چند حرف ساده بنویس.", "That name won’t do. Write a few simple letters.")
            else -> { own.name(id + sub, shown); changes++; null }
        }
    }

    override fun self(on: Boolean) = Kashi.onMain { own.self = on }

    private fun forgetGone() = own.only(store.servers.mapTo(HashSet()) { it.id }.apply { store.subs.forEach { add(it.id) } })

    // ---- adding, refreshing, taking away

    override fun add(text: String, from: String): JSONObject {
        val wrapped = text.trim().startsWith(DeepLink.SCHEME, true); val items = DeepLink.fromShared(text).orEmpty()
        val links = items.filter { it.kind == DeepLink.SUB }
        val configs = when {
            wrapped -> items.filter { it.kind == DeepLink.CONFIG }.joinToString("\n") { it.text }
            links.isEmpty() -> text
            else -> text.lines().filter { DeepLink.classify(it)?.kind != DeepLink.SUB }.joinToString("\n")
        }
        val read = if (configs.isBlank()) emptyList() else runCatching { LinkParser.parseMany(configs).first }.getOrDefault(emptyList())
        if (read.isEmpty() && links.isEmpty()) return JSONObject().put("error", tx("این لینک کانفیگ نیست", "This link is not a config"))
        fun same(s: ServerConfig) = if (s.isJson) s.json.toString() else SubRefresh.strictIdentity(s)
        val had = Kashi.onMain { store.servers.toList() }.mapTo(HashSet(), ::same); val fresh = read.filter { had.add(same(it)) }
        val subs = Kashi.onMain {
            // the first one ever is chosen with it (Store.addServers); any other waits for a hand
            if (fresh.isNotEmpty()) store.addServers(fresh)
            val ids = links.map { l -> store.subs.firstOrNull { it.url == l.text }?.id ?: newId("sub").also { store.subs.add(Subscription(it, l.name.ifEmpty { Uri.parse(l.text).fragment.orEmpty().trim() }.ifEmpty { Subscriptions.defaultName(l.text) }, l.text)) } }
            if (ids.isNotEmpty()) store.saveSubs()
            val told = Tongue.speaking(null) {                      // on the TV, in the TV's language
                if (ids.isEmpty()) tx("گوشی «$from» سرور تازه‌ای به فیلترشکن اضافه کرد", "The phone “$from” added a new server to the VPN")
                else tx("گوشی «$from» اشتراک تازه‌ای به فیلترشکن اضافه کرد", "The phone “$from” added a new subscription to the VPN")
            }
            if (fresh.isNotEmpty() || ids.isNotEmpty()) Toast.makeText(ctx, told, Toast.LENGTH_LONG).show()
            say(null); ids.forEach { fetch(it) }; ids
        }
        if (fresh.isNotEmpty()) write()
        return JSONObject().apply { if (subs.isEmpty() || fresh.isNotEmpty()) put("added", fresh.size); if (subs.isNotEmpty()) put("sub", subs.first()) }
    }

    /** The list is made to text beside the main thread: with hundreds of servers the TV's picture would stop for it. */
    private fun write() {
        val (list, mark) = Kashi.onMain { store.servers.toList() to store.beginServersWrite() }
        val json = store.serversJson(list)
        Kashi.onMain { store.writeServersJson(json, mark) }
    }

    override fun refresh(sub: String): String? = Kashi.onMain {
        if (store.subs.none { it.id == sub }) return@onMain tx("این اشتراک پیدا نشد", "Subscription not found")
        if (!AndroidBox.hasNetwork(ctx)) return@onMain OFFLINE.toString()
        say(null); fetch(sub); null
    }

    private fun fetch(sub: String) { if (busy.add(sub)) scope.launch { bring(sub, true) } }

    /** Asks the panel for its servers and puts them in place of those it had (as AppWork.refreshNow). [told]: somebody waits to hear of it. */
    private suspend fun bring(id: String, told: Boolean) = try {
        val sub = Kashi.onMain { store.subs.firstOrNull { it.id == id } }; var why = ""
        val got = sub?.let { try { XrayTester.coreLock.withLock { SubFetch.fetch(ctx, store, it.url, Subscriptions.userAgentOf(it.userAgent)).result } } catch (e: CancellationException) { throw e } catch (e: Exception) { why = e.message ?: "failed"; null } }
        val at = System.currentTimeMillis(); val had = Kashi.onMain { store.servers.toList() }
        fun merged(all: List<ServerConfig>) = if (sub == null || got == null) null else SubRefresh.applyFetch(all, sub, got.servers, got.usage, got.errors, at)
        val first = merged(had); var changed = false
        val news = Kashi.onMain {
            val i = store.subs.indexOfFirst { it.id == id }; if (sub == null || i < 0) return@onMain null          // taken away meanwhile
            val made = if (store.servers.toList() == had) first else merged(store.servers.toList())
            store.subs[i] = (made?.sub ?: SubRefresh.failed(sub, why, at)).copy(autoUpdate = store.subs[i].autoUpdate, userAgent = store.subs[i].userAgent)
            val name = { (own.name(id) ?: Discreet.sub(sub.name, i + 1)).let { tx("«\u2068$it\u2069»", "“\u2068$it\u2069”") } }
            val new = made?.merged?.servers
            if (new.isNullOrEmpty()) return@onMain both {
                if (sub.serverCount > 0) tx("اشتراک ${name()} تازه نشد. همان سرورهای قبلی ماند.", "The subscription ${name()} was not refreshed. The servers it had are still there.")
                else tx("اشتراک ${name()} سروری نداد. لینکش را نگاه کن، یا کمی بعد «تازه کن» را بزن.", "The subscription ${name()} gave no servers. Check its link, or press “Refresh” in a while.")
            }
            // what was measured was where it stood before
            for (s in new) store.serverById(s.id)?.let { if (it.address != s.address || it.port != s.port) marks.remove(s.id) }
            val here = store.serverById(store.selection)?.subId == id; val list = SubRefresh.replace(store.servers.toList(), id, new)
            store.servers.clear(); store.servers.addAll(list); changed = true
            if (store.selection.isEmpty()) store.saveSelection(new.first().id) else store.repairSelection(if (here) new.first().id else "")
            forgetGone()
            both { tx("اشتراک ${name()} تازه شد: ${Names.digits(new.size)} سرور.", "The subscription ${name()} was refreshed: ${Names.digits(new.size)} servers.") }
        }
        // the servers first: a box that stops between the two must not have "refreshed" beside the old list
        if (changed) write()
        Kashi.onMain { store.saveSubs(); if (told && news != null) say(news) }
    } finally { Kashi.onMain { busy.remove(id); changes++ } }

    /** IRNetFree refreshes its subscriptions only while its own screen is open, which it hardly ever is on this TV. Asked every few minutes. */
    suspend fun keepFresh() {
        if (!AndroidBox.hasNetwork(ctx) || System.currentTimeMillis() < BuildConfig.BUILT_AT) return
        val (all, every) = Kashi.onMain { store.settings.let { s -> (if (s.autoUpdateSubs) store.subs.toList() else emptyList()) to maxOf(s.autoUpdateInterval * 60_000L, FRESH_MS) } }
        for (s in all) if (SubRefresh.due(s, System.currentTimeMillis(), every)) {
            if (!Kashi.onMain { !trying && finding == null && busy.add(s.id) }) return
            bring(s.id, false)
        }
    }

    override fun remove(id: String, sub: String): String? = Kashi.onMain {
        val used = store.serverById(store.selection)?.takeIf { parts.vpnWanted || VpnState.isActive }
        when {
            sub.isEmpty() && store.serverById(id) == null -> tx("این سرور پیدا نشد", "Server not found")
            sub.isNotEmpty() && store.subs.none { it.id == sub } -> tx("این اشتراک پیدا نشد", "Subscription not found")
            used != null && sub.isEmpty() && used.id == id -> tx("فیلترشکن همین حالا از این سرور استفاده می‌کند. اول سرور دیگری را انتخاب کن.", "The VPN is using this server right now. Choose another one first.")
            used != null && sub.isNotEmpty() && used.subId == sub -> tx("سروری که حالا وصل است مال همین اشتراک است. اول سرور دیگری را انتخاب کن.", "The server that is connected now is from this subscription. Choose another one first.")
            else -> { if (sub.isEmpty()) store.deleteServer(id) else store.deleteSubscription(sub); forgetGone(); say(null); null }
        }
    }

    /** IRNetFree's own screens and its notification in the TV's language. */
    fun speak(language: String) = Kashi.onMain { store.run { if (settings.lang != language) updateSettings { it.copy(lang = language) } } }

    private companion object {
        const val TAG = "VpnServers"
        val OFFLINE = Words("تلویزیون الان اینترنت ندارد. اول وای‌فای یا کابلش را درست کن.", "The TV has no internet right now. Fix its Wi-Fi or cable first.")
        /** IRNetFree's word for that, in the language it had at that moment. */
        val STALLED = listOf(I18n.FA, I18n.EN).map { I18n.word(it, "health.stalled") }
        /** The last word is news for so long. */
        const val SAID_MS = 3_600_000L
        /** A subscription is asked for by itself at most this often, whatever its settings say. */
        const val FRESH_MS = 6 * 3_600_000L
    }
}
