package com.winnix.base.ui.core

import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.navigation.fragment.NavHostFragment
import com.winnix.base.R
import com.winnix.base.databinding.ActivityMainBinding
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMainBinding

    override fun onCreate(savedInstanceState: Bundle?) {
        enableTransparentEdgeToEdge()
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        if (savedInstanceState == null && (intent.getBooleanExtra(OPEN_WORKOUT, false) || intent.getBooleanExtra(OPEN_WEEK, false))) {
            val host = supportFragmentManager.findFragmentById(R.id.fragmentContainer) as NavHostFragment
            val navigation = host.navController
            navigation.graph = navigation.navInflater.inflate(R.navigation.nav_graph).apply {
                setStartDestination(if (intent.getBooleanExtra(OPEN_WEEK, false)) R.id.weeklyPlanFragment else R.id.workoutFragment)
            }
        }
    }

    companion object {
        const val OPEN_WORKOUT = "openWorkout"
        const val OPEN_COACH = "openCoach"
        const val OPEN_WEEK = "openWeek"
        const val OPEN_WORKOUT_ID = "workoutId"
    }

    /**
     * Draws behind both system bars and the display cutout on every API level, not only on 35+ where
     * it is enforced. Screens pad themselves through BaseFragment.insetStrategy.
     * `auto` picks dark or light bar icons from the current night mode.
     */
    private fun enableTransparentEdgeToEdge() {
        val transparent = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = transparent, navigationBarStyle = transparent)
    }
}
