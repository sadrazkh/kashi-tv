package ir.kashi.tv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** The files of the box and its flashes, for the phones to put in order. */
class FileCabinet(private val ctx: Context, private val parts: Kashi.Parts) : Cabinet {
    override fun brief(): JSONObject = JSONObject().put("n", 0).put("job", JSONObject.NULL)
    override fun list(place: String, path: String): JSONObject = no()
    override fun find(place: String, q: String): JSONObject = no()
    override fun folder(place: String, path: String, name: String): String? = NOT
    override fun rename(place: String, path: String, name: String): String? = NOT
    override fun move(place: String, paths: List<String>, to: String, into: String, copy: Boolean): String? = NOT
    override fun stop(): String? = NOT
    override fun bin(): JSONObject = JSONObject().put("bin", JSONArray())
    override fun throwAway(place: String, paths: List<String>): String? = NOT
    override fun bringBack(ids: List<String>): String? = NOT
    override fun empty(ids: List<String>): String? = NOT
    override fun begin(place: String, path: String, name: String, size: Long): JSONObject = no()
    override fun piece(id: String, at: Long, b: ByteArray): JSONObject = no()
    override fun take(place: String, path: String, at: Long): ByteArray? = null

    private fun no() = JSONObject().put("error", NOT)
    private companion object { const val NOT = "این کار هنوز نمی‌شود" }
}
