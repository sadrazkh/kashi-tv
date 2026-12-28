package ir.kashi.tv

import android.content.Context
import org.json.JSONObject

/** The box's own backup, and a box made of one. */
class BackupBox(private val ctx: Context, private val parts: Kashi.Parts) : Backup {
    override fun about(): JSONObject = JSONObject().put("at", 0).put("photos", 0).put("size", 0)
    override fun make(photos: Boolean): JSONObject = no()
    override fun take(at: Long): ByteArray? = null
    override fun begin(size: Long): String? = NOT
    override fun piece(at: Long, b: ByteArray): JSONObject = no()
    override fun open(code: String): JSONObject = no()
    override fun restore(by: Pairing.Device): JSONObject = no()

    private fun no() = JSONObject().put("error", NOT)
    private companion object { const val NOT = "این کار هنوز نمی‌شود" }
}
