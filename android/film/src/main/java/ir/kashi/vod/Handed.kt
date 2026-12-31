package ir.kashi.vod

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Bundle

/**
 * The address a phone gave to Kashi (FilmApp.kt), put where this app looks for its server. Kashi ends this process when the address
 * changes and starts it anew, so it is enough to look once, before any screen is made. What was handed over before is remembered:
 * a server that somebody chose on the TV itself stays until a phone gives another one.
 */
class Handed : ContentProvider() {
    private var handed: String? = null

    override fun onCreate(): Boolean {
        val ctx = context ?: return false
        val now = ctx.getSharedPreferences("film", Context.MODE_PRIVATE).getString("url", null)
        handed = now
        val own = ctx.getSharedPreferences("vod_handed", Context.MODE_PRIVATE)
        if (now == own.getString("url", null)) return true
        val store = Store(ctx)
        if (now != store.server) {
            store.signOut()                                     // the account is of the other server, and so is what was watched there
            store.beats.deleteRecursively()
            store.server = now
        }
        // both on the disk before anybody hears of it, and the account first: Kashi ends this process as soon as it has its answer
        ctx.getSharedPreferences("vod_store", Context.MODE_PRIVATE).edit().commit()
        own.edit().putString("url", now).commit()
        return true
    }

    /** Kashi asks which address this process began with. */
    override fun call(method: String, arg: String?, extras: Bundle?) = Bundle().apply { putString("url", handed) }

    override fun query(uri: Uri, projection: Array<String>?, selection: String?, args: Array<String>?, order: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, args: Array<String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<String>?) = 0
}
