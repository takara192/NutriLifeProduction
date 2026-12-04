package com.winnix.base.data.workout

import kotlinx.serialization.Serializable
import com.winnix.base.domain.workout.WeeklyWorkoutReport
import retrofit2.http.*

@Serializable data class HealthSourcePolicy(val origin: String,val storageAllowed: Boolean,val reportsAllowed: Boolean=false,val policyRef: String)
@Serializable data class HealthSourceRecord(val recordId: String,val origin: String,val sourceModifiedAt: String,val name: String,val exerciseCode: String,val startedAt: String,val endedAt: String)
@Serializable data class HealthImport(val id: String,val scopeId: String,val recordId: String,val origin: String,val name: String,val exerciseCode: String,val startedAt: String,val endedAt: String,val recordedDurationSeconds: Long,val durationBasis: String,val source: String,val status: String,val revision: Int,val sourceModifiedAt: String,val updatedAt: String,val decision: String?=null,val reportEligible: Boolean,val permissionStatus: String,val accepting: Boolean)
@Serializable data class HealthImportPage(val items: List<HealthImport>,val nextCursor: String?)
@Serializable data class HealthConnection(val scopeId: String,val permissionStatus: String,val checkedAt: String,val accepting: Int)
@Serializable data class HealthConnectionRequest(val scopeId: String,val permissionStatus: String,val stopReceiving: Boolean=false,val resumeReceiving: Boolean=false,val unverified: Boolean=false)
@Serializable data class HealthConnectionResult(val scopeId: String,val permissionStatus: String,val accepting: Boolean)
@Serializable data class HealthImportRequest(val scopeId: String,val sourceUseConfirmed: Boolean,val records: List<HealthSourceRecord>)
@Serializable data class HealthSyncRequest(val scopeId: String,val updates: List<HealthSourceRecord>,val deletedRecordIds: List<String>)
@Serializable data class HealthSyncResult(val updated: List<HealthImport>,val deleted: Int)
@Serializable data class HealthDecision(val decision: String)
@Serializable data class HealthDeleted(val id: String,val deleted: Boolean)
@Serializable data class CombinedDay(val date: String,val internalCount: Int,val externalCount: Int,val sourceIntervalSeconds: Long)
@Serializable data class CombinedReport(val weekStart: String,val timeZone: String,val workoutCount: Int,val internalWorkoutCount: Int,val externalWorkoutCount: Int,val internalRecordedSeconds: Long,val sourceIntervalSeconds: Long,val durationBasis: String,val days: List<CombinedDay>)
interface HealthConnectApi {
    @GET("api/v1/health-connect/sources") suspend fun sources(@Header("Authorization") auth: String): WorkoutEnvelope<List<HealthSourcePolicy>>
    @GET("api/v1/health-connect/connections") suspend fun connections(@Header("Authorization") auth: String): WorkoutEnvelope<List<HealthConnection>>
    @PUT("api/v1/health-connect/connection") suspend fun connection(@Header("Authorization") auth: String,@Body body: HealthConnectionRequest): WorkoutEnvelope<HealthConnectionResult>
    @GET("api/v1/health-connect/imports") suspend fun imports(@Header("Authorization") auth: String,@Query("scopeId") scope: String?,@Query("after") after: String?,@Query("from") from: String?,@Query("to") to: String?): WorkoutEnvelope<HealthImportPage>
    @POST("api/v1/health-connect/imports") suspend fun importRecords(@Header("Authorization") auth: String,@Body body: HealthImportRequest): WorkoutEnvelope<List<HealthImport>>
    @POST("api/v1/health-connect/sync") suspend fun sync(@Header("Authorization") auth: String,@Body body: HealthSyncRequest): WorkoutEnvelope<HealthSyncResult>
    @PUT("api/v1/health-connect/imports/{id}/decision") suspend fun decide(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String,@Body body: HealthDecision): WorkoutEnvelope<HealthImport>
    @DELETE("api/v1/health-connect/imports/{id}") suspend fun delete(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String): WorkoutEnvelope<HealthDeleted>
    @GET("api/v1/reports/workouts/combined") suspend fun combined(@Header("Authorization") auth: String,@Query("weekStart") week: String): WorkoutEnvelope<CombinedReport>
}
