package ir.kashi.tv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** YouTube on the phones. [open]: puts an address on the TV, or says what is in the way. */
class Tube(private val ctx: Context, private val open: (String) -> String?) : YouTube {
    override fun all(): JSONObject = JSONObject().put("key", false).put("channels", JSONArray()).put("fresh", JSONArray()).put("seen", JSONArray()).put("busy", false).put("failed", false)
    override fun search(q: String): JSONObject = JSONObject().put("error", "کلید جست‌وجو هنوز گذاشته نشده").put("tv", true)
    override fun channel(id: String): JSONObject = JSONObject().put("error", "این کانال پیدا نشد")
    override fun picture(id: String): ByteArray? = null
    override fun play(id: String): String? = open("https://www.youtube.com/watch?v=$id")
    override fun mine(id: String, name: String, on: Boolean): JSONObject = JSONObject().put("error", "این کانال پیدا نشد")
    override fun mine(url: String): JSONObject = JSONObject().put("error", "این کانال پیدا نشد")
    override fun key(key: String): String? = "این کلید کار نکرد"
}
