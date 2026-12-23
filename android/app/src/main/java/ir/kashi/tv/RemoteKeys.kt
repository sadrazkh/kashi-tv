package ir.kashi.tv

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * The remote's keys inside other apps. Android gives an app no other way to press a key elsewhere;
 * this permission is given once by hand and survives a restart.
 *
 * The arrows are real key presses from Android 13 on. Before it there is no such action, so the
 * focus is moved from here instead: that works in ordinary apps, and not in one that draws its
 * whole screen itself (YouTube for TV does).
 */
class RemoteKeys : AccessibilityService() {
    /** The launchers this box came with. */
    private var others = emptySet<String>()
    private val main = Handler(Looper.getMainLooper())

    override fun onServiceConnected() {
        live = this
        others = packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)
            .map { it.activityInfo.packageName }.toSet() - packageName - SETTINGS          // Android's stand-in while it starts is in its settings
        onward()                        // after a start the other launcher may have come before this service
    }
    override fun onUnbind(intent: Intent?): Boolean { live = null; return super.onUnbind(intent) }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) { if (event?.packageName?.toString() in others) onward() }

    /**
     * An Android TV ranks its own launcher above any other, whatever the owner chooses: there the
     * Home key and every start lead to it, and from here on to Kashi. It also passes by for a moment
     * between two apps, and speaks up from behind one: so what counts is what is there a little later.
     */
    private fun onward(tries: Int = 8) {
        main.removeCallbacksAndMessages(null)
        main.postDelayed({
            val shown = rootInActiveWindow?.packageName?.toString()
            if (live !== this) return@postDelayed
            if (shown == null) { if (tries > 0) onward(tries - 1) }
            else if (shown in others && !Kashi.of(this).box.isHome())
                runCatching { startActivity(Intent(this, HomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }, 350)
    }
    override fun onInterrupt() {}

    fun press(k: Key): Boolean = when (k) {
        Key.BACK -> performGlobalAction(GLOBAL_ACTION_BACK)
        Key.UP -> arrow(GLOBAL_ACTION_DPAD_UP, View.FOCUS_UP)
        Key.DOWN -> arrow(GLOBAL_ACTION_DPAD_DOWN, View.FOCUS_DOWN)
        Key.LEFT -> arrow(GLOBAL_ACTION_DPAD_LEFT, View.FOCUS_LEFT)
        Key.RIGHT -> arrow(GLOBAL_ACTION_DPAD_RIGHT, View.FOCUS_RIGHT)
        Key.OK -> if (REAL_KEYS) performGlobalAction(GLOBAL_ACTION_DPAD_CENTER) else click()
        else -> false
    }

    fun type(text: String): Boolean {
        val field = rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable } ?: return false
        val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
        return field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun arrow(action: Int, direction: Int): Boolean = if (REAL_KEYS) performGlobalAction(action) else moveFocus(direction)

    private fun moveFocus(direction: Int): Boolean {
        val root = rootInActiveWindow ?: return false
        val from = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        // a whole list has the focus until a key goes into it (a row of it, which takes clicks, may hold more to focus: not that)
        val inside = if (from == null || from.isClickable) null else (0 until from.childCount).firstNotNullOfOrNull { i -> from.getChild(i)?.let(::firstFocusable) }
        val to = if (from == null) firstFocusable(root) ?: return false else inside ?: from.focusSearch(direction)
        // the end of a list is no refusal
        return to == null || to == from || to.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
    }

    private fun click(): Boolean {
        var n = rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        while (n != null && !n.isClickable) n = n.parent
        return n?.performAction(AccessibilityNodeInfo.ACTION_CLICK) ?: false
    }

    private fun firstFocusable(n: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (n.isFocusable && n.isVisibleToUser) return n
        for (i in 0 until n.childCount) n.getChild(i)?.let { c -> firstFocusable(c)?.let { return it } }
        return null
    }

    companion object {
        private val SETTINGS = setOf("com.android.settings", "com.android.tv.settings")
        val REAL_KEYS = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
        /** The running service; null until the permission is given. */
        @Volatile var live: RemoteKeys? = null
            private set
    }
}
