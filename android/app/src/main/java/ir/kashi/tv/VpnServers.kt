package ir.kashi.tv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** The VPN's servers for the phones. */
class VpnServers(private val ctx: Context, private val parts: Kashi.Parts) : Servers {
    override fun now(): JSONObject = JSONObject().put("on", parts.vpnWanted)
    override fun list(): JSONObject = JSONObject().put("n", 0).put("servers", JSONArray()).put("subs", JSONArray())
    override fun choose(id: String): String? = "این سرور پیدا نشد"
    override fun fastest(): String? = "هنوز سروری نیست"
    override fun add(text: String, from: String): JSONObject = JSONObject().put("error", "این لینک کانفیگ نیست")
    override fun refresh(sub: String): String? = "این اشتراک پیدا نشد"
    override fun remove(id: String, sub: String): String? = "این سرور پیدا نشد"
}
