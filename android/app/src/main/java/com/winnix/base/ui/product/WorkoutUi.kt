package com.winnix.base.ui.product

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.graphics.PathParser
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding

internal object WorkoutUi {
    val canvas = Color.rgb(246, 248, 244)
    val ink = Color.rgb(25, 43, 34)
    val green = Color.rgb(36, 92, 68)
    val muted = Color.rgb(82, 102, 90)
    val edge = Color.rgb(219, 229, 220)
    val selected = Color.rgb(231, 241, 232)

    enum class Action { PRIMARY, SECONDARY, TAB, SELECTED }

    enum class Icon(val outline: String) {
        BRAND("M12,20 C7,16 3,13 3,8.5 C3,4 8.5,3 12,7 C15.5,3 21,4 21,8.5 C21,13 17,16 12,20 Z M4,11 H8 L10,8.5 L13,14 L15,11 H20"),
        HOME("M3,10 L12,3 L21,10 V21 H15 V14 H9 V21 H3 Z"),
        FOOD("M4,3 V8 Q4,11 7,11 Q10,11 10,8 V3 M7,3 V21 M19,3 Q15,5 15,13 H19 M19,3 V21"),
        PLAN("M4,5 H20 Q21,5 21,6 V20 Q21,21 20,21 H4 Q3,21 3,20 V6 Q3,5 4,5 Z M7,3 V7 M17,3 V7 M3,10 H21 M8,15 H10 M14,15 H16"),
        EXERCISE("M2,12 H6 L9,5 L13,19 L16,12 H22"),
        PROGRESS("M4,3 V20 H21 M8,16 V13 M13,16 V9 M18,16 V5"),
        ACCOUNT("M12,3 A4.5,4.5 0,1 1,12,12 A4.5,4.5 0,1 1,12,3 Z M4,21 V19 Q4,15 12,15 Q20,15 20,19 V21"),
        NOTIFICATIONS("M18,8 A6,6 0,0 0,6,8 C6,15 3,15 3,17 H21 C21,15 18,15 18,8 Z M10,21 Q12,22 14,21"),
        BACK("M12,5 L5,12 L12,19 M5,12 H21")
    }

    fun icon(context: Context, icon: Icon): Drawable = object : Drawable() {
        private val path = PathParser.createPathFromPathData(icon.outline)
        private val size = context.dp(24)
        private var tint: ColorStateList? = null
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = green
            style = Paint.Style.STROKE
            strokeWidth = 1.75f
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }

        override fun draw(canvas: Canvas) {
            val saved = canvas.save()
            canvas.translate(bounds.left.toFloat(), bounds.top.toFloat())
            canvas.scale(bounds.width() / 24f, bounds.height() / 24f)
            canvas.drawPath(path, paint)
            canvas.restoreToCount(saved)
        }

        override fun setAlpha(alpha: Int) { paint.alpha = alpha }
        override fun setColorFilter(filter: ColorFilter?) { paint.colorFilter = filter }

        override fun setTintList(tint: ColorStateList?) {
            this.tint = tint
            onStateChange(state)
        }

        override fun isStateful(): Boolean = tint?.isStateful == true

        override fun onStateChange(state: IntArray): Boolean {
            val color = tint?.getColorForState(state, green) ?: green
            if (paint.color == color) return false
            paint.color = color
            invalidateSelf()
            return true
        }

        @Suppress("OVERRIDE_DEPRECATION")
        override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
        override fun getIntrinsicWidth(): Int = size
        override fun getIntrinsicHeight(): Int = size
    }

    fun Context.dp(value: Int) = (value * resources.displayMetrics.density + .5f).toInt()

    fun surface(context: Context, fill: Int, radius: Int, outlined: Boolean = false) =
        GradientDrawable().apply {
            setColor(fill)
            cornerRadius = with(context) { dp(radius) }.toFloat()
            if (outlined) setStroke(with(context) { dp(1) }, edge)
        }

    fun text(context: Context, value: String, size: Float = 15f, color: Int = ink, bold: Boolean = false) =
        TextView(context).apply {
            text = value
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
        }

    fun heading(parent: LinearLayout, value: String, size: Float = 20f): TextView =
        text(parent.context, value, size, bold = true).also {
            it.setAccessibilityHeadingCompat()
            parent.addView(it, item(parent.context, 10))
        }

    private fun TextView.setAccessibilityHeadingCompat() {
        androidx.core.view.ViewCompat.setAccessibilityHeading(this, true)
    }

    fun item(context: Context, bottom: Int = 8) = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply {
        bottomMargin = with(context) { dp(bottom) }
    }

    fun card(parent: LinearLayout, fill: Int = Color.WHITE, padding: Int = 16): LinearLayout =
        LinearLayout(parent.context).apply {
            orientation = LinearLayout.VERTICAL
            background = surface(context, fill, 16, outlined = true)
            val inset = context.dp(padding)
            setPadding(inset, inset, inset, inset)
            parent.addView(this, item(context, 12))
        }

    fun scrollPage(activity: AppCompatActivity): LinearLayout {
        val inset = activity.dp(18)
        val content = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(activity).apply {
            isFillViewport = true
            setBackgroundColor(canvas)
            addView(content)
        }
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.updatePadding(
                left = inset + bars.left,
                top = inset + bars.top,
                right = inset + bars.right,
                bottom = inset + maxOf(bars.bottom, keyboard.bottom)
            )
            WindowInsetsCompat.CONSUMED
        }
        activity.setContentView(scroll)
        return content
    }

    fun button(context: Context, caption: String, style: Action, click: () -> Unit) = Button(context).apply {
        text = caption
        val tab = style == Action.TAB || style == Action.SELECTED
        textSize = if (tab) 12f else 13f
        isAllCaps = false
        setTypeface(typeface, Typeface.BOLD)
        letterSpacing = 0f
        minHeight = context.dp(48)
        minimumHeight = minHeight
        minWidth = 0
        minimumWidth = 0
        stateListAnimator = null
        backgroundTintList = null
        val fill = when (style) {
            Action.PRIMARY -> green
            Action.SECONDARY -> Color.WHITE
            Action.TAB -> Color.TRANSPARENT
            Action.SELECTED -> selected
        }
        val outline = style == Action.SECONDARY
        background = RippleDrawable(
            ColorStateList.valueOf(if (style == Action.PRIMARY) 0x33FFFFFF else 0x22245C44),
            surface(context, fill, 11, outline),
            surface(context, Color.WHITE, 11)
        )
        setTextColor(if (style == Action.PRIMARY) Color.WHITE else green)
        val inset = context.dp(if (tab) 8 else 12)
        setPadding(inset, context.dp(7), inset, context.dp(7))
        gravity = Gravity.CENTER
        isSelected = style == Action.SELECTED
        setOnClickListener { click() }
    }

    fun tabs(parent: LinearLayout, actions: List<Pair<String, () -> Unit>>, selectedIndex: Int) {
        val context = parent.context
        val row = LinearLayout(context)
        val scroll = HorizontalScrollView(context).apply {
            isHorizontalScrollBarEnabled = false
            addView(row)
        }
        parent.addView(scroll, item(context, 14))
        actions.forEachIndexed { index, (caption, click) ->
            val tab = button(context, caption, if (index == selectedIndex) Action.SELECTED else Action.TAB, click)
            row.addView(tab, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
            if (index == selectedIndex) scroll.post {
                scroll.scrollTo((tab.right - scroll.width).coerceAtLeast(0), 0)
            }
        }
    }
}
