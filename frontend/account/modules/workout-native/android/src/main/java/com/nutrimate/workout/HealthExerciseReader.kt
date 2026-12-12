package com.nutrimate.workout

import android.content.Context
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Instant

internal class HealthExerciseReader(private val context: Context) {
    private val type = ExerciseSessionRecord::class
    val permissions = setOf(HealthPermission.getReadPermission(type))

    private fun sdkStatus() = if (Build.VERSION.SDK_INT < 28) HealthConnectClient.SDK_UNAVAILABLE
        else HealthConnectClient.getSdkStatus(context)

    private fun client(): HealthConnectClient {
        check(sdkStatus() == HealthConnectClient.SDK_AVAILABLE) { "Health Connect chưa sẵn sàng." }
        return HealthConnectClient.getOrCreate(context)
    }

    suspend fun status(): String = when (sdkStatus()) {
        HealthConnectClient.SDK_AVAILABLE ->
            if (client().permissionController.getGrantedPermissions().containsAll(permissions)) "GRANTED" else "REVOKED"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "PROVIDER_UPDATE_REQUIRED"
        else -> "UNAVAILABLE"
    }

    private fun record(value: ExerciseSessionRecord): Map<String, String> {
        val code = when (value.exerciseType) {
            ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "running"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING, ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "cycling"
            else -> "other"
        }
        val name = when (code) {
            "walking" -> "Đi bộ"
            "running" -> "Chạy bộ"
            "cycling" -> "Đạp xe"
            else -> "Buổi tập"
        }
        return mapOf(
            "recordId" to value.metadata.id,
            "origin" to value.metadata.dataOrigin.packageName,
            "sourceModifiedAt" to value.metadata.lastModifiedTime.toString(),
            "name" to (value.title?.trim()?.takeIf { it.isNotEmpty() }?.take(120) ?: name),
            "exerciseCode" to code,
            "startedAt" to value.startTime.toString(),
            "endedAt" to value.endTime.toString(),
        )
    }

    suspend fun preview(end: String, pageToken: String?): Map<String, Any?> {
        val until = Instant.parse(end)
        val from = until.minusSeconds(30 * 86_400L)
        val page = client().readRecords(ReadRecordsRequest(type, TimeRangeFilter.between(from, until), pageToken = pageToken, pageSize = 50))
        return mapOf(
            "records" to page.records.filter { it.metadata.dataOrigin.packageName != context.packageName }.map(::record),
            "next" to page.pageToken,
        )
    }

    suspend fun reserveChangesToken(): String = client().getChangesToken(ChangesTokenRequest(recordTypes = setOf(type)))

    suspend fun changes(token: String): Map<String, Any> {
        val page = client().getChanges(token)
        return mapOf(
            "expired" to page.changesTokenExpired,
            "next" to page.nextChangesToken,
            "more" to page.hasMore,
            "updated" to page.changes.filterIsInstance<UpsertionChange>().mapNotNull { (it.record as? ExerciseSessionRecord)?.let(::record) },
            "deleted" to page.changes.filterIsInstance<DeletionChange>().map { it.recordId },
        )
    }
}
