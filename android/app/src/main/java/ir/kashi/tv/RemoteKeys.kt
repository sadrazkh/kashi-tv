package ir.kashi.tv

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.drawable.GradientDrawable
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.util.TypedValue
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.TextView
import org.json.JSONObject
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.TimeUnit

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
    private val patience = Patience()

    override fun onServiceConnected() {
        live = this
        others = packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)
            .map { it.activityInfo.packageName }.toSet() - packageName - SETTINGS          // Android's stand-in while it starts is in its settings
        onward()                        // after a start the other launcher may have come before this service
        Kashi.early(this, "RemoteKeys")
    }
    override fun onUnbind(intent: Intent?): Boolean { live = null; return super.onUnbind(intent) }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString() ?: return
        if (pkg in others) onward()
        Kashi.of(this).lock.saw(pkg, event.className?.toString().orEmpty())
    }

    /** A line at the top of whatever is on, for some seconds. It takes no key and no touch, and what plays goes on under it. */
    fun line(text: String) {
        val hand = Handler(Looper.getMainLooper())
        hand.post {
            runCatching {
                val px = resources.displayMetrics.heightPixels / 540f
                val v = TextView(this).apply {
                    this.text = text; setTextColor(0xFFFFF4DF.toInt()); setTextSize(TypedValue.COMPLEX_UNIT_PX, 24 * px); typeface = resources.getFont(com.irnetfree.vpn.R.font.vazirmatn_800)
                    background = GradientDrawable().apply { setColor(0xF2092F33.toInt()); cornerRadius = 18 * px }
                    setPadding((28 * px).toInt(), (10 * px).toInt(), (28 * px).toInt(), (10 * px).toInt())
                }
                val at = WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSLUCENT).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = (27 * px).toInt() }
                val windows = getSystemService(WindowManager::class.java)
                windows.addView(v, at)
                hand.postDelayed({ runCatching { windows.removeView(v) } }, 10_000)
            }.onFailure { Log.w("Kashi", "line", it) }
        }
    }

    /**
     * An Android TV ranks its own launcher above any other, whatever the owner chooses: there the
     * Home key and every start lead to it, and from here on to Kashi. It also passes by for a moment
     * between two apps, and speaks up from behind one: so what counts is what is there a little later.
     */
    private fun onward(tries: Int = 8, ms: Long = 350) {
        main.removeCallbacksAndMessages(null)
        main.postDelayed({
            // one that was there before this service says nothing of itself: then the list of all windows tells, but only at the end, as between two apps it is not right yet
            val top = rootInActiveWindow ?: if (tries == 0) front else null
            val shown = runCatching { appOf(top) }.getOrNull()
            if (live !== this) return@postDelayed
            if (shown == null) { if (asks(top)) onward(tries, 2_000) else if (tries > 0) onward(tries - 1) }
            else if (shown in others && !Kashi.left && !Kashi.of(this).box.isHome()) {
                // what a phone has just opened takes a while to show, and Kashi must not come over it
                if (SystemClock.elapsedRealtime() - opened < 3_000) onward(tries)
                else if (patience.may(SystemClock.elapsedRealtime())) runCatching { startActivity(HomeActivity.intent(this, "keys").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
        }, ms)
    }
    override fun onInterrupt() {}

    /**
     * What is in front. Android knows it from what the windows say, and one that was open before this service came says nothing:
     * for that the service asks for the list of all windows (its flag), which does not depend on them.
     */
    private val front: AccessibilityNodeInfo? get() = rootInActiveWindow
        ?: runCatching { windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }?.root }.getOrNull()

    /** A question of Android's own, such as whether Kashi may name nets: it lies over an app, and is none that somebody opened. */
    private fun asks(top: AccessibilityNodeInfo?) = top?.window?.type == AccessibilityWindowInfo.TYPE_SYSTEM
    /** Whose [top] is; under such a question the app behind it, where Android tells of that one at all. */
    private fun appOf(top: AccessibilityNodeInfo?): String? =
        (if (asks(top)) windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }?.root else top)?.packageName?.toString()

    /** The app in front; null: it is not known. */
    fun shown(): String? = runCatching { appOf(front) }.getOrNull()

    fun press(k: Key): Boolean = when (k) {
        Key.BACK -> performGlobalAction(GLOBAL_ACTION_BACK)
        Key.UP -> arrow(GLOBAL_ACTION_DPAD_UP, View.FOCUS_UP)
        Key.DOWN -> arrow(GLOBAL_ACTION_DPAD_DOWN, View.FOCUS_DOWN)
        Key.LEFT -> arrow(GLOBAL_ACTION_DPAD_LEFT, View.FOCUS_LEFT)
        Key.RIGHT -> arrow(GLOBAL_ACTION_DPAD_RIGHT, View.FOCUS_RIGHT)
        Key.OK -> if (REAL_KEYS) performGlobalAction(GLOBAL_ACTION_DPAD_CENTER) else click()
        else -> false
    }

    /**
     * What has the focus. An app made with Compose names it only once that part of it was looked at
     * (Android 14 does so by itself), and until then nothing, or the one before: then it is searched for.
     */
    private fun focused(root: AccessibilityNodeInfo? = front): AccessibilityNodeInfo? {
        val named = root?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (root == null || named?.isFocused == true) return named
        val next = ArrayDeque(listOf(root))
        var left = 400                                  // a long page is not worth a slow answer
        while (left-- > 0) {
            val n = next.removeFirstOrNull() ?: break
            if (n.isEditable && !n.isFocused) n.refresh()             // what is remembered of it may be from before the touch
            if (n.isFocused) return n
            for (i in 0 until n.childCount) n.getChild(i)?.takeIf { it.isVisibleToUser }?.let(next::add)
        }
        return null
    }

    fun type(text: String): Boolean {
        val field = focused()?.takeIf { it.isEditable } ?: return false
        val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
        return field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    /** The place on the TV one is writing in now, as {text, hint, password}; null: there is none. */
    fun field(): JSONObject? {
        val f = runCatching { focused() }.getOrNull()?.takeIf { it.isEditable } ?: return null
        val hint = f.hintText?.toString() ?: ""
        val text = if (f.isPassword || f.isShowingHintText) "" else f.text?.toString() ?: ""
        return JSONObject().put("text", text.take(500)).put("hint", hint.take(80)).put("password", f.isPassword)
    }

    /** What a keyboard's last key does: search, go, send. */
    fun enter(): Boolean = Build.VERSION.SDK_INT >= 30 &&
        focused()?.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id) == true

    /**
     * A finger on the phone's picture of the TV. What takes clicks there is clicked; a touch itself is
     * for the apps that draw their whole screen alone, as it takes the focus away from the arrows.
     */
    fun tap(x: Int, y: Int): Boolean {
        front?.let { clickableAt(it, x, y) }?.let { n ->
            if (n.isFocusable) n.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            if (n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
        }
        val stroke = GestureDescription.StrokeDescription(Path().apply { moveTo(x.toFloat(), y.toFloat()) }, 0, 60)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }

    /** The innermost, and of two over each other the upper one. */
    private fun clickableAt(n: AccessibilityNodeInfo, x: Int, y: Int): AccessibilityNodeInfo? {
        if (!n.isVisibleToUser || !Rect().also(n::getBoundsInScreen).contains(x, y)) return null
        for (i in n.childCount - 1 downTo 0) n.getChild(i)?.let { c -> clickableAt(c, x, y) }?.let { return it }
        return n.takeIf { it.isClickable && it.isEnabled }
    }

    /** The screen as it is now, from Android 11 on. */
    fun look(): Bitmap? {
        if (Build.VERSION.SDK_INT < 30) return null
        val got = SynchronousQueue<Any>()
        takeScreenshot(Display.DEFAULT_DISPLAY, { it.run() }, object : TakeScreenshotCallback {
            override fun onSuccess(r: ScreenshotResult) {
                val b = r.hardwareBuffer.use { h -> Bitmap.wrapHardwareBuffer(h, r.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false) }
                got.offer(b ?: Unit, 2, TimeUnit.SECONDS)
            }
            override fun onFailure(code: Int) { got.offer(Unit, 2, TimeUnit.SECONDS) }
        })
        return got.poll(5, TimeUnit.SECONDS) as? Bitmap
    }

    private fun arrow(action: Int, direction: Int): Boolean = if (REAL_KEYS) performGlobalAction(action) else moveFocus(direction)

    private fun moveFocus(direction: Int): Boolean {
        val root = front ?: return false
        val from = focused(root)
        // a whole list has the focus until a key goes into it (a row of it, which takes clicks, may hold more to focus: not that)
        val inside = if (from == null || from.isClickable) null else (0 until from.childCount).firstNotNullOfOrNull { i -> from.getChild(i)?.let(::firstFocusable) }
        val to = if (from == null) firstFocusable(root) ?: return false else inside ?: from.focusSearch(direction)
        // the end of a list is no refusal
        return to == null || to == from || to.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
    }

    private fun click(): Boolean {
        var n = focused()
        while (n != null && !n.isClickable) n = n.parent
        return n?.performAction(AccessibilityNodeInfo.ACTION_CLICK) ?: false
    }

    private fun firstFocusable(n: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (n.isFocusable && n.isVisibleToUser) return n
        for (i in 0 until n.childCount) n.getChild(i)?.let { c -> firstFocusable(c)?.let { return it } }
        return null
    }

    companion object {
        val SETTINGS = setOf("com.android.settings", "com.android.tv.settings")
        /** Whether the running service may see the screen. */
        val canLook get() = Build.VERSION.SDK_INT >= 30 && live != null
        val REAL_KEYS = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
        /** The permission is given, though the service may be still on its way. */
        fun given(ctx: Context) = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES).orEmpty().contains(ctx.packageName + "/")
        /** When Kashi last opened something. */
        @Volatile var opened = 0L
        /** The running service; null until the permission is given. */
        @Volatile var live: RemoteKeys? = null
            private set
    }
}
