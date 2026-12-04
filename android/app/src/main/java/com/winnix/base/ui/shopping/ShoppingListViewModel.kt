package com.winnix.base.ui.shopping

import androidx.lifecycle.ViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.winnix.base.data.remote.weeklyplan.ShoppingListDto
import com.winnix.base.data.remote.weeklyplan.ShoppingItemUpdateDto
import com.winnix.base.data.remote.weeklyplan.ShoppingRefreshDto
import com.winnix.base.data.remote.weeklyplan.WeeklyPlanApi
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import retrofit2.HttpException
import retrofit2.Retrofit
import javax.inject.Inject

data class ShoppingListState(
    val loading: Boolean = false,
    val list: ShoppingListDto? = null,
    val error: ShoppingListError? = null,
)

enum class ShoppingListError { SignIn, LoadFailed, Conflict }

@HiltViewModel
class ShoppingListViewModel @Inject constructor(retrofit: Retrofit, savedState: SavedStateHandle) : ViewModel() {
    private val api = retrofit.create(WeeklyPlanApi::class.java)
    private val planId: String = checkNotNull(savedState.get<String>("planId"))
    private val mutableState = MutableStateFlow(ShoppingListState())
    val state = mutableState.asStateFlow()

    init { retry() }

    fun retry() = request { api.readShoppingList(planId) }

    fun refresh() {
        val list = state.value.list ?: return
        request { api.refreshShoppingList(planId, ShoppingRefreshDto(list.planRevision)) }
    }

    fun setPurchased(itemId: String, purchased: Boolean) {
        val list = state.value.list ?: return
        if (list.state != "CURRENT" || list.items.none { it.id == itemId && it.status != "ARCHIVED" }) return
        request {
            api.updateShoppingItem(itemId, ShoppingItemUpdateDto(list.revision, if (purchased) "PURCHASED" else "PENDING"))
            api.readShoppingList(planId)
        }
    }

    private fun request(action: suspend () -> ShoppingListDto) {
        if (state.value.loading) return
        mutableState.value = state.value.copy(loading = true, error = null)
        viewModelScope.launch {
            try {
                mutableState.value = ShoppingListState(list = action())
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (error is HttpException && error.code() == 409) {
                    // Reload after a race; never replay a write whose outcome may be unknown.
                    try {
                        mutableState.value = ShoppingListState(list = api.readShoppingList(planId), error = ShoppingListError.Conflict)
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (reloadError: Exception) {
                        failed(reloadError)
                    }
                } else failed(error)
            }
        }
    }

    private fun failed(error: Exception) {
        mutableState.value = ShoppingListState(error = if (error is HttpException && error.code() == 401)
            ShoppingListError.SignIn else ShoppingListError.LoadFailed)
    }
}
