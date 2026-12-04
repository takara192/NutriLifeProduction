package com.winnix.base.ui.weeklyplan

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.winnix.base.data.remote.weeklyplan.WeeklyPlanApi
import com.winnix.base.data.remote.weeklyplan.WeeklyPlanDto
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import retrofit2.HttpException
import retrofit2.Retrofit
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import javax.inject.Inject

data class WeeklyPlanState(
    val waiting: Boolean = false,
    val week: WeeklyPlanDto? = null,
    val error: WeeklyPlanError? = null,
)

enum class WeeklyPlanError { SignIn, LoadFailed }

@HiltViewModel
class WeeklyPlanViewModel @Inject constructor(retrofit: Retrofit) : ViewModel() {
    private val api = retrofit.create(WeeklyPlanApi::class.java)
    private val mutableState = MutableStateFlow(WeeklyPlanState())
    val state = mutableState.asStateFlow()
    private var selectedDate: String? = null
    private var request: Job? = null

    init { load(null) }

    fun retry() = load(selectedDate)
    fun currentWeek() = load(null)

    fun moveWeek(direction: Int) {
        val monday = state.value.week?.weekStart ?: return
        val format = isoCalendarFormat()
        val date = format.parse(monday) ?: return
        val calendar = format.calendar.apply {
            time = date
            add(Calendar.DAY_OF_MONTH, 7 * direction)
        }
        load(format.format(calendar.time))
    }

    private fun load(date: String?) {
        selectedDate = date
        request?.cancel()
        mutableState.value = WeeklyPlanState(waiting = true)
        request = viewModelScope.launch {
            try {
                mutableState.value = WeeklyPlanState(week = api.readWeek(date))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                val reason = if (error is HttpException && error.code() == 401) {
                    WeeklyPlanError.SignIn
                } else {
                    WeeklyPlanError.LoadFailed
                }
                mutableState.value = WeeklyPlanState(error = reason)
            }
        }
    }
}

// UTC is only a calendar axis here. The server supplies the user's local day.
internal fun isoCalendarFormat() = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply {
    isLenient = false
    calendar = GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT).apply {
        gregorianChange = Date(Long.MIN_VALUE)
        isLenient = false
    }
}
