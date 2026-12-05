package com.winnix.base.ui.product

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView

internal object WorkoutUi {
    val canvas = Color.rgb(246, 248, 244)
    val ink = Color.rgb(25, 43, 34)
    val green = Color.rgb(36, 92, 68)
    val muted = Color.rgb(82, 102, 90)
    val edge = Color.rgb(219, 229, 220)
    val selected = Color.rgb(231, 241, 232)

    enum class Action { PRIMARY, SECONDARY, TAB, SELECTED }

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
