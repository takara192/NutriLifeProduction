package com.winnix.base.ui.weeklyplan

import android.view.ViewGroup
import android.os.Bundle
import android.widget.TextView
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.fragment.app.viewModels
import com.winnix.base.R
import com.winnix.base.data.remote.weeklyplan.WeeklyPlanDto
import com.winnix.base.databinding.FragmentWeeklyPlanBinding
import com.winnix.base.databinding.ItemWeeklyPlanDayBinding
import com.winnix.base.ui.core.WindowInsetStrategy
import com.winnix.base.ui.core.base.BaseFragment
import com.winnix.base.ui.utils.repeatOnView
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Locale

@AndroidEntryPoint
class WeeklyPlanFragment : BaseFragment<FragmentWeeklyPlanBinding>(FragmentWeeklyPlanBinding::inflate) {
    private val viewModel: WeeklyPlanViewModel by viewModels()

    override val insetStrategy = WindowInsetStrategy.ManualHandle { top, bottom ->
        binding.root.updatePadding(top = top, bottom = bottom)
    }

    override fun setUpListener() {
        binding.weekBack.setOnClickListener { navController.navigateUp() }
        binding.weekPrevious.setOnClickListener { viewModel.moveWeek(-1) }
        binding.weekNext.setOnClickListener { viewModel.moveWeek(1) }
        binding.weekCurrent.setOnClickListener { viewModel.currentWeek() }
        binding.weekRetry.setOnClickListener { viewModel.retry() }
        binding.weekShopping.setOnClickListener {
            viewModel.state.value.week?.plan?.id?.takeIf(String::isNotBlank)?.let { planId ->
                navController.navigate(R.id.shoppingListFragment, Bundle().apply { putString("planId", planId) })
            }
        }
    }

    override fun setupObserver() {
        repeatOnView { launch { viewModel.state.collect(::render) } }
    }

    private fun render(state: WeeklyPlanState) {
        binding.weekProgress.isVisible = state.waiting
        binding.weekRetry.isVisible = state.error != null
        binding.weekPrevious.isEnabled = state.week != null
        binding.weekNext.isEnabled = state.week != null
        binding.weekCurrent.isEnabled = !state.waiting
        binding.weekStatus.text = when (state.error) {
            WeeklyPlanError.SignIn -> getString(R.string.week_plan_sign_in)
            WeeklyPlanError.LoadFailed -> getString(R.string.week_plan_load_error)
            null -> ""
        }
        binding.weekStatus.isVisible = state.error != null
        binding.weekRange.isVisible = state.week != null
        binding.weekShopping.isVisible = !state.waiting && state.week?.plan?.id?.isNotBlank() == true
        binding.weekDays.removeAllViews()
        state.week?.let(::renderWeek)
    }

    private fun renderWeek(week: WeeklyPlanDto) {
        val first = week.weekStart
        val last = week.days.lastOrNull()?.date ?: first
        binding.weekRange.text = getString(R.string.week_plan_range, displayDate(first), displayDate(last))
        val plan = week.plan
        binding.weekStatus.isVisible = true
        binding.weekStatus.text = if (plan == null) {
            getString(R.string.week_plan_empty)
        } else {
            getString(R.string.week_plan_revision, plan.revision)
        }
        val types = linkedMapOf(
            "BREAKFAST" to R.string.week_plan_breakfast,
            "LUNCH" to R.string.week_plan_lunch,
            "DINNER" to R.string.week_plan_dinner,
            "SNACK" to R.string.week_plan_snack,
        )
        val itemsByDate = week.items.groupBy { it.date }
        for (day in week.days) {
            val card = ItemWeeklyPlanDayBinding.inflate(layoutInflater, binding.weekDays, false)
            card.dayHeading.text = displayDate(day.date)
            val planned = day.planned
            card.daySummary.text = getString(
                R.string.week_plan_day_summary, amount(planned.energyKcal), amount(planned.proteinG),
                amount(planned.carbG), amount(planned.fatG),
            )
            card.dayGoal.text = day.targetKcal?.let { getString(R.string.week_plan_target, amount(it)) }
                ?: getString(R.string.week_plan_missing_target)
            val actual = day.actualKcal
            card.dayActual.isVisible = actual?.toBigDecimalOrNull()?.signum() == 1
            card.dayActual.text = getString(R.string.week_plan_actual, amount(actual))

            val byMeal = itemsByDate[day.date].orEmpty().groupBy { it.mealType }
            for ((type, label) in types) {
                val section = byMeal[type].orEmpty()
                appendText(card.dayMeals, getString(label), heading = true)
                if (section.isEmpty()) appendText(card.dayMeals, getString(R.string.week_plan_slot_empty))
                for (item in section) {
                    val details = getString(R.string.week_plan_dish, item.title, amount(item.portions), amount(item.nutrients.energyKcal))
                    appendText(card.dayMeals, if (item.logged) getString(R.string.week_plan_dish_logged, details) else details)
                }
            }
            binding.weekDays.addView(card.root)
        }
    }

    private fun appendText(parent: ViewGroup, value: String, heading: Boolean = false) {
        parent.addView(TextView(requireContext()).apply {
            text = value
            if (heading) setTextAppearance(com.google.android.material.R.style.TextAppearance_Material3_TitleSmall)
        })
    }

    private fun displayDate(day: String): String {
        val iso = isoCalendarFormat()
        val date = iso.parse(day) ?: return day
        return SimpleDateFormat("EEEE, dd/MM/yyyy", Locale.forLanguageTag("vi-VN")).apply {
            timeZone = iso.timeZone
        }.format(date)
    }

    private fun amount(raw: String?): String {
        val value = raw?.toBigDecimalOrNull() ?: return getString(R.string.week_plan_unknown)
        return NumberFormat.getNumberInstance(Locale.forLanguageTag("vi-VN")).apply {
            maximumFractionDigits = 2
        }.format(value)
    }
}
