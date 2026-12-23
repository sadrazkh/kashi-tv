package ir.kashi.tv

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Build
import android.os.Bundle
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
    override fun onServiceConnected() { live = this }
    override fun onUnbind(intent: Intent?): Boolean { live = null; return super.onUnbind(intent) }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}

    fun press(k: Key): Boolean = when (k) {
        Key.BACK -> performGlobalAction(GLOBAL_ACTION_BACK)
        Key.HOME -> performGlobalAction(GLOBAL_ACTION_HOME)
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
        val to = if (from == null) firstFocusable(root) else from.focusSearch(direction)
        return to?.performAction(AccessibilityNodeInfo.ACTION_FOCUS) ?: false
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
        val REAL_KEYS = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
        /** The running service; null until the permission is given. */
        @Volatile var live: RemoteKeys? = null
            private set
    }
}
