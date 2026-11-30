package com.winnix.base.ui.shopping

import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.Button
import android.widget.TextView
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.fragment.app.viewModels
import com.winnix.base.R
import com.winnix.base.data.remote.weeklyplan.ShoppingItemDto
import com.winnix.base.data.remote.weeklyplan.ShoppingListDto
import com.winnix.base.databinding.FragmentShoppingListBinding
import com.winnix.base.ui.core.WindowInsetStrategy
import com.winnix.base.ui.core.base.BaseFragment
import com.winnix.base.ui.utils.repeatOnView
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

@AndroidEntryPoint
class ShoppingListFragment : BaseFragment<FragmentShoppingListBinding>(FragmentShoppingListBinding::inflate) {
    private val viewModel: ShoppingListViewModel by viewModels()

    override val insetStrategy = WindowInsetStrategy.ManualHandle { top, bottom ->
        binding.root.updatePadding(top = top, bottom = bottom)
    }

    override fun setUpListener() {
        binding.shoppingBack.setOnClickListener { navController.navigateUp() }
        binding.shoppingRefresh.setOnClickListener { viewModel.refresh() }
        binding.shoppingRetry.setOnClickListener { viewModel.retry() }
    }

    override fun setupObserver() {
        repeatOnView { launch {
            viewModel.state.collect { state ->
                binding.shoppingProgress.isVisible = state.loading
                binding.shoppingRefresh.isEnabled = !state.loading && state.list != null
                binding.shoppingRetry.isVisible = state.error != null
                binding.shoppingRetry.isEnabled = !state.loading
                binding.shoppingStatus.text = state.error?.let { getString(when (it) {
                    ShoppingListError.SignIn -> R.string.shopping_sign_in
                    ShoppingListError.LoadFailed -> R.string.shopping_load_error
                    ShoppingListError.Conflict -> R.string.shopping_conflict
                }) } ?: state.list?.let { list ->
                    if (list.state == "STALE" || list.id == null) getString(R.string.shopping_stale)
                    else getString(R.string.shopping_current, list.sourceRevision ?: 0, list.revision)
                }.orEmpty()
                binding.shoppingItems.removeAllViews()
                val list = state.list ?: return@collect
                if (list.items.none { it.status != "ARCHIVED" }) appendLine(getString(R.string.shopping_empty))
                val archived = list.items.count { it.status == "ARCHIVED" }
                if (archived > 0) appendLine(getString(R.string.shopping_archived, archived))
                for (item in list.items.filter { it.status != "ARCHIVED" }) renderItem(list, item, state)
                for (item in list.items.filter { it.status == "ARCHIVED" }) {
                    appendLine(getString(R.string.shopping_archived_item, item.name), heading = true)
                    val snapshot = item.archivedSnapshot
                    if (snapshot == null) appendLine(getString(R.string.shopping_archive_unknown))
                    else {
                        val statusLabel = when (snapshot.status) {
                            "PURCHASED" -> R.string.shopping_purchased
                            "NEEDS_REVIEW" -> R.string.shopping_review
                            else -> R.string.shopping_pending
                        }
                        appendLine(getString(R.string.shopping_archive_snapshot, getString(statusLabel), amount(snapshot.purchaseQty), item.unit))
                        snapshot.contributions.forEach { source -> appendLine("• ${source.recipeTitle}: ${amount(source.quantity)} ${source.unit}") }
                    }
                }
            }
        } }
    }

    private fun renderItem(list: ShoppingListDto, item: ShoppingItemDto, state: ShoppingListState) {
        val purchased = item.status == "PURCHASED"
        val check = CheckBox(requireContext()).apply {
            text = "${item.name}: ${amount(item.overrideQty ?: item.computedQty)} ${item.unit} · ${if (purchased) getString(R.string.shopping_purchased) else if (item.status == "NEEDS_REVIEW") getString(R.string.shopping_review) else getString(R.string.shopping_pending)}"
            isChecked = purchased
            isEnabled = !state.loading && list.state == "CURRENT"
            setOnCheckedChangeListener { _, checked -> viewModel.setPurchased(item.id, checked) }
        }
        binding.shoppingItems.addView(check)
        if (item.status == "NEEDS_REVIEW") {
            appendLine(getString(R.string.shopping_changed, amount(item.previousComputedQty ?: item.computedQty), amount(item.computedQty), item.unit))
            binding.shoppingItems.addView(Button(requireContext()).apply {
                text = getString(R.string.shopping_confirm_pending)
                isEnabled = !state.loading && list.state == "CURRENT"
                setOnClickListener { viewModel.setPurchased(item.id, false) }
            })
        }
        item.contributions.forEach { source -> appendLine("• ${source.recipeTitle}: ${amount(source.quantity)} ${source.unit}") }
    }

    private fun appendLine(value: String, heading: Boolean = false) {
        binding.shoppingItems.addView(TextView(requireContext()).apply {
            text = value
            setPadding(0, 8, 0, 8)
            if (heading) setTextAppearance(com.google.android.material.R.style.TextAppearance_Material3_TitleSmall)
        }, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }

    private fun amount(raw: String): String {
        val value = raw.toBigDecimalOrNull() ?: return raw
        return NumberFormat.getNumberInstance(Locale.forLanguageTag("vi-VN"))
            .apply { maximumFractionDigits = 6 }.format(value)
    }
}
