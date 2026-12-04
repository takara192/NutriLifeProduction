package com.winnix.base.ui.components

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.graphics.drawable.StateListDrawable
import android.content.res.ColorStateList
import android.text.InputFilter
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.winnix.base.R
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

private val ink = Color.rgb(25, 43, 34)
private val muted = Color.rgb(82, 105, 92)
private val edge = Color.rgb(218, 230, 220)
private val pale = Color.rgb(240, 247, 240)
private val danger = Color.rgb(159, 47, 46)
private val vi = Locale.forLanguageTag("vi-VN")

private fun Context.dp(value: Int) = (value * resources.displayMetrics.density + 0.5f).toInt()
private fun Context.surface(color: Int, round: Int, outline: Int? = null) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(round).toFloat()
    if (outline != null) setStroke(dp(1), outline)
}

private fun Context.label(value: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
    text = value
    textSize = size
    setTextColor(color)
    if (bold) setTypeface(typeface, Typeface.BOLD)
}

fun Context.nutriAction(value: String, primary: Boolean = false, destructive: Boolean = false) =
    label(value, 15f, if (primary) Color.WHITE else ink, true).apply {
        val shade = if (destructive) danger else context.getColor(R.color.nutrimate_primary)
        gravity = Gravity.CENTER
        minHeight = dp(48)
        setPadding(dp(12), dp(8), dp(12), dp(8))
        val fill = StateListDrawable().apply {
            addState(intArrayOf(-android.R.attr.state_enabled), context.surface(0xFFF2F4F1.toInt(), 13, edge))
            addState(intArrayOf(), context.surface(if (primary) shade else pale, 13, if (primary) null else edge))
        }
        background = RippleDrawable(ColorStateList.valueOf(0x20245C44), fill, null)
        setTextColor(ColorStateList(arrayOf(intArrayOf(-android.R.attr.state_enabled), intArrayOf()),
            intArrayOf(muted, if (primary) Color.WHITE else ink)))
        isFocusable = true
        isClickable = true
        isEnabled = true
        accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(host: View, info: android.view.accessibility.AccessibilityNodeInfo) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                info.className = android.widget.Button::class.java.name
            }
        }
    }

class NutriMateOverlay(private val activity: ComponentActivity, private val title: String) {
    private val host = activity.findViewById<FrameLayout>(android.R.id.content)
    private var layer: FrameLayout? = null
    private var back: OnBackPressedCallback? = null
    private var originalAccessibility: List<Pair<View, Int>> = emptyList()
    private var previousFocus: View? = null
    private var previousAdjustment = 0
    private var message: String? = null
    private var body: View? = null
    private val actions = mutableListOf<Triple<String, Boolean, () -> Unit>>()

    fun message(text: String) = apply { message = text }
    fun content(view: View) = apply { body = view }
    fun action(text: String, primary: Boolean = false, handle: (() -> Unit)? = null) = apply {
        actions += Triple(text, primary, { dismiss(); handle?.invoke() })
    }
    fun submit(text: String, commit: () -> Boolean) = apply {
        actions += Triple(text, true, { if (commit()) dismiss() })
    }

    fun show() {
        if (layer != null || activity.isFinishing || activity.isDestroyed) return
        val context = activity
        val overlay = FrameLayout(context).apply {
            setBackgroundColor(0x990F251B.toInt())
            isClickable = true
        }
        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = context.surface(Color.WHITE, 24)
            setPadding(context.dp(20), context.dp(16), context.dp(20), context.dp(20))
            isClickable = true
        }
        val heading = context.label(title, 21f, ink, true).apply {
            setPadding(0, 0, 0, context.dp(12))
            isFocusableInTouchMode = true
            ViewCompat.setAccessibilityHeading(this, true)
        }
        val contents = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        message?.let {
            contents.addView(context.label(it, 15f, muted).apply { setPadding(0, 0, 0, context.dp(12)) })
        }
        body?.let { contents.addView(it, LinearLayout.LayoutParams(-1, -2)) }
        actions.forEach { (caption, primary, handler) ->
            val destructive = caption.startsWith("Xóa ") || caption.startsWith("Bỏ ")
            contents.addView(context.nutriAction(caption, primary, destructive).apply {
                setOnClickListener { handler() }
            }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = context.dp(8) })
        }
        card.addView(heading, LinearLayout.LayoutParams(-1, -2))
        card.addView(ScrollView(context).apply {
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
            addView(contents)
        }, LinearLayout.LayoutParams(-1, -2, 1f))
        val width = minOf(host.width.takeIf { it > 0 } ?: context.resources.displayMetrics.widthPixels, context.dp(514))
        overlay.addView(card, FrameLayout.LayoutParams(width - context.dp(24), -2, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
        ViewCompat.setOnApplyWindowInsetsListener(overlay) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(safe.left, safe.top + context.dp(12), safe.right, maxOf(safe.bottom, keyboard.bottom) + context.dp(10))
            insets
        }
        previousFocus = activity.currentFocus
        previousAdjustment = activity.window.attributes.softInputMode
        activity.window.setSoftInputMode((previousAdjustment and WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST.inv()) or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        originalAccessibility = (0 until host.childCount).map { index ->
            val child = host.getChildAt(index)
            child to child.importantForAccessibility.also { child.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
        }
        layer = overlay
        host.addView(overlay, FrameLayout.LayoutParams(-1, -1))
        ViewCompat.requestApplyInsets(overlay)
        heading.requestFocus()
        ViewCompat.setAccessibilityPaneTitle(overlay, title)
        heading.sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED)
        back = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = dismiss()
        }.also { activity.onBackPressedDispatcher.addCallback(activity, it) }
    }

    fun dismiss() {
        val overlay = layer ?: return
        ViewCompat.getWindowInsetsController(overlay)?.hide(WindowInsetsCompat.Type.ime())
        host.removeView(overlay)
        layer = null
        originalAccessibility.forEach { (view, value) -> view.importantForAccessibility = value }
        activity.window.setSoftInputMode(previousAdjustment)
        previousFocus?.requestFocus()
        back?.remove()
        back = null
    }
}

fun ComponentActivity.nutriChoice(title: String, options: List<String>, selected: Int = -1, select: (Int) -> Unit) {
    val overlay = NutriMateOverlay(this, title)
    val items = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    options.forEachIndexed { index, option ->
        items.addView(nutriAction(option, index == selected).apply {
            isSelected = index == selected
            setOnClickListener { overlay.dismiss(); select(index) }
        }, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(6) })
    }
    overlay.content(items).action("Đóng").show()
}

fun ComponentActivity.nutriDate(initial: LocalDate, clear: (() -> Unit)? = null, select: (LocalDate) -> Unit) {
    var shown = YearMonth.from(initial)
    val overlay = NutriMateOverlay(this, "Chọn ngày")
    val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val monthLabel = label("", 16f, ink, true).apply { gravity = Gravity.CENTER }
    val days = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    fun draw() {
        monthLabel.text = "Tháng ${shown.monthValue} · ${shown.year}"
        days.removeAllViews()
        val first = shown.atDay(1).dayOfWeek.value - 1
        repeat((first + shown.lengthOfMonth() + 6) / 7) { week ->
            val row = LinearLayout(this)
            repeat(7) { column ->
                val day = week * 7 + column - first + 1
                val cell = if (day in 1..shown.lengthOfMonth()) {
                    val date = shown.atDay(day)
                    nutriAction(day.toString(), date == initial).apply {
                        setPadding(0, 0, 0, 0)
                        contentDescription = date.format(DateTimeFormatter.ofPattern("EEEE, dd/MM/uuuu", vi))
                        isSelected = date == initial
                        setOnClickListener { overlay.dismiss(); select(date) }
                    }
                } else View(this)
                row.addView(cell, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(2) })
            }
            days.addView(row, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(3) })
        }
    }
    body.addView(LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(nutriAction("‹").apply {
            contentDescription = "Tháng trước"
            setOnClickListener { shown = shown.minusMonths(1); draw() }
        })
        addView(monthLabel, LinearLayout.LayoutParams(0, -2, 1f))
        addView(nutriAction("›").apply {
            contentDescription = "Tháng sau"
            setOnClickListener { shown = shown.plusMonths(1); draw() }
        })
    })
    body.addView(LinearLayout(this).apply {
        listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN").forEach { day ->
            addView(label(day, 13f, muted, true).apply { gravity = Gravity.CENTER }, LinearLayout.LayoutParams(0, dp(30), 1f))
        }
    }, ViewGroup.LayoutParams(-1, -2))
    body.addView(days)
    draw()
    overlay.content(body).action("Hủy")
    if (clear != null) overlay.action("Xóa ngày", handle = clear)
    overlay.show()
}

fun ComponentActivity.nutriTime(initial: LocalTime, select: (LocalTime) -> Unit) {
    val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val fields = LinearLayout(this)
    body.addView(fields, LinearLayout.LayoutParams(-1, -2))
    fun addField(caption: String, value: Int): EditText {
        val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        column.addView(label(caption, 14f, muted))
        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            filters = arrayOf(InputFilter.LengthFilter(2))
            setText("%02d".format(Locale.ROOT, value))
            setTextColor(ink)
            contentDescription = caption
            minHeight = dp(48)
            gravity = Gravity.CENTER
            background = surface(pale, 12, edge)
        }
        column.addView(input, LinearLayout.LayoutParams(-1, -2))
        fields.addView(column, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(6) })
        return input
    }
    val hour = addField("Giờ", initial.hour)
    val minute = addField("Phút", initial.minute)
    val error = label("", 14f, danger).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    body.addView(error, LinearLayout.LayoutParams(-1, -2))
    NutriMateOverlay(this, "Chọn giờ").content(body).action("Hủy").submit("Dùng giờ này") {
        val h = hour.text.toString().toIntOrNull()
        val m = minute.text.toString().toIntOrNull()
        when {
            h == null || h !in 0..23 -> { error.text = "Nhập giờ từ 00 đến 23"; hour.requestFocus(); false }
            m == null || m !in 0..59 -> { error.text = "Nhập phút từ 00 đến 59"; minute.requestFocus(); false }
            else -> { select(LocalTime.of(h, m)); true }
        }
    }.show()
}

fun ComponentActivity.nutriNotice(message: String) {
    val host = findViewById<FrameLayout>(android.R.id.content)
    val notice = label(message, 14f, Color.WHITE, true).apply {
        setPadding(dp(16), dp(12), dp(16), dp(12))
        background = surface(getColor(R.color.nutrimate_primary), 15)
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    val bottom = ViewCompat.getRootWindowInsets(host)?.getInsets(WindowInsetsCompat.Type.systemBars())?.bottom ?: 0
    host.addView(notice, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply {
        setMargins(dp(16), 0, dp(16), bottom + dp(16))
    })
    notice.sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
    notice.postDelayed({ host.removeView(notice) }, 3600)
}
