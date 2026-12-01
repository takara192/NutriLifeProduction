package com.winnix.base.motion

import com.winnix.base.data.workout.WorkoutSessionManager
import com.winnix.base.data.workout.WorkoutRepository
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

/** Debug-only entry point for real-device instrumentation. */
@EntryPoint @InstallIn(SingletonComponent::class)
interface MotionTestDependencies { fun sessions(): WorkoutSessionManager; fun workouts(): WorkoutRepository }
