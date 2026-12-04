package com.winnix.base.data.workout

import com.winnix.base.domain.workout.*
import com.winnix.base.domain.motion.*
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.PUT
import retrofit2.http.DELETE
import java.time.Instant
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

@Serializable
data class WorkoutEnvelope<T>(val data: T)
@Serializable
data class WorkoutErrorBody(val error: WorkoutErrorContent, val requestId: String)
@Serializable
data class WorkoutErrorContent(val code: String, val message: String, val fields: Map<String, String>)

class WorkoutApiException(val status: Int, val code: String, override val message: String, val fields: Map<String, String> = emptyMap()) : Exception(message)

interface WorkoutApi {
    @GET("api/v1/training/sessions/{id}/capture")
    suspend fun trainingCapture(@Header("Authorization") auth: String, @Path("id") id: String): WorkoutEnvelope<TrainingCaptureStep>
    @PUT("api/v1/training/sessions/{id}/steps/{index}")
    suspend fun saveTrainingStep(@Header("Authorization") auth: String, @Path("id") id: String, @Path("index") index: Int, @Body data: JsonObject): WorkoutEnvelope<JsonObject>
    @POST("api/v1/motion-leases") suspend fun acquireMotion(@Header("Authorization") auth: String,@Body body: MotionLeaseRequest): WorkoutEnvelope<MotionLease>
    @PUT("api/v1/motion-leases/{captureId}") suspend fun renewMotion(@Header("Authorization") auth: String,@Path("captureId") captureId: String,@Header("X-Motion-Lease") token: String): WorkoutEnvelope<MotionLease>
    @DELETE("api/v1/motion-leases/{captureId}") suspend fun releaseMotion(@Header("Authorization") auth: String,@Path("captureId") captureId: String,@Header("X-Motion-Lease") token: String): WorkoutEnvelope<MotionLeaseReleased>
    @GET("api/v1/exercise-types") suspend fun catalog(@Header("Authorization") auth: String): WorkoutEnvelope<List<ExerciseType>>
    @GET("api/v1/workouts") suspend fun history(@Header("Authorization") auth: String, @Query("cursor") cursor: String?,@Query("from") from: String?,@Query("to") to: String?,@Query("q") q: String?,@Query("exerciseTypeId") exercise: String?): WorkoutEnvelope<WorkoutPage>
    @GET("api/v1/workouts/{id}") suspend fun detail(@Header("Authorization") auth: String, @Path("id") id: String): WorkoutEnvelope<WorkoutDetail>
    @POST("api/v1/workouts") suspend fun create(@Header("Authorization") auth: String, @Header("Idempotency-Key") key: String, @Body body: CreateWorkout): WorkoutEnvelope<WorkoutDetail>
    @GET("api/v1/workout-context") suspend fun context(@Header("Authorization") auth: String): WorkoutEnvelope<WorkoutContext>
    @PUT("api/v1/workouts/{id}") suspend fun update(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String,@Header("Idempotency-Key") key: String,@Body body: CreateWorkout): WorkoutEnvelope<WorkoutDetail>
    @DELETE("api/v1/workouts/{id}") suspend fun delete(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String,@Header("Idempotency-Key") key: String): WorkoutEnvelope<DeletedWorkout>
    @GET("api/v1/workout-drafts") suspend fun drafts(@Header("Authorization") auth: String): WorkoutEnvelope<List<ServerDraftSummary>>
    @GET("api/v1/workout-drafts/{id}") suspend fun draft(@Header("Authorization") auth: String,@Path("id") id: String): WorkoutEnvelope<ServerWorkoutDraft>
    @PUT("api/v1/workout-drafts/{id}") suspend fun saveDraft(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String,@Header("Idempotency-Key") key: String,@Body body: SaveDraftRequest): WorkoutEnvelope<ServerWorkoutDraft>
    @DELETE("api/v1/workout-drafts/{id}") suspend fun deleteDraft(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String,@Header("Idempotency-Key") key: String): WorkoutEnvelope<DeletedWorkout>
    @POST("api/v1/workout-drafts/{id}/complete") suspend fun completeDraft(@Header("Authorization") auth: String,@Path("id") id: String,@Header("If-Match") revision: String,@Header("Idempotency-Key") key: String,@Body body: CreateWorkout): WorkoutEnvelope<WorkoutDetail>
    @GET("api/v1/reports/workouts/weekly") suspend fun weekly(@Header("Authorization") auth: String,@Query("weekStart") week: String): WorkoutEnvelope<WeeklyWorkoutReport>
}

@Singleton
class WorkoutRepository @Inject constructor() {
    // A dedicated strict converter: never reuse the tolerant sample-list converter for workout data.
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = true; coerceInputValues = false; isLenient = false; encodeDefaults = false }
    private val client = OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).build()
    private fun api(session: WorkoutSession) = Retrofit.Builder().baseUrl(session.baseUrl).client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(WorkoutApi::class.java)
    private fun health(s: WorkoutSession)=Retrofit.Builder().baseUrl(s.baseUrl).client(client).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(HealthConnectApi::class.java)
    suspend fun healthSources(s: WorkoutSession)=call {health(s).sources("Bearer ${s.accessToken}").data}
    suspend fun healthConnections(s: WorkoutSession)=call {health(s).connections("Bearer ${s.accessToken}").data}
    suspend fun healthConnection(s: WorkoutSession,b: HealthConnectionRequest)=call {health(s).connection("Bearer ${s.accessToken}",b).data}
    suspend fun healthImports(s: WorkoutSession,scope: String?=null,after: String?=null,from: String?=null,to: String?=null)=call {health(s).imports("Bearer ${s.accessToken}",scope,after,from,to).data}
    suspend fun importHealth(s: WorkoutSession,b: HealthImportRequest)=call {health(s).importRecords("Bearer ${s.accessToken}",b).data}
    suspend fun syncHealth(s: WorkoutSession,b: HealthSyncRequest)=call {health(s).sync("Bearer ${s.accessToken}",b).data}
    suspend fun decideHealth(s: WorkoutSession,r: HealthImport,decision: String)=call {health(s).decide("Bearer ${s.accessToken}",r.id,"\"${r.revision}\"",HealthDecision(decision)).data}
    suspend fun deleteHealth(s: WorkoutSession,r: HealthImport)=call {health(s).delete("Bearer ${s.accessToken}",r.id,"\"${r.revision}\"").data}
    suspend fun combined(s: WorkoutSession,week: String)=call {health(s).combined("Bearer ${s.accessToken}",week).data.also {requireValid(it.weekStart==week&&it.days.size==7&&it.workoutCount==it.internalWorkoutCount+it.externalWorkoutCount&&it.days.sumOf {d->d.internalCount+d.externalCount}==it.workoutCount)}}

    private suspend fun <T> call(action: suspend () -> T): T = try { action() } catch (e: CancellationException) { throw e } catch (e: HttpException) {
        val body = try { json.decodeFromString<WorkoutErrorBody>(e.response()?.errorBody()?.string().orEmpty()) } catch (_: Exception) { null }
        throw WorkoutApiException(e.code(), body?.error?.code ?: "HTTP_ERROR", body?.error?.message ?: "Chưa thể tải dữ liệu. Hãy thử lại.", body?.error?.fields ?: emptyMap())
    } catch (_: kotlinx.serialization.SerializationException) { throw WorkoutApiException(0, "INVALID_RESPONSE", "Phản hồi thiếu hoặc sai cấu trúc. Chưa coi đây là dữ liệu hợp lệ.")
    } catch (_: java.io.IOException) { throw WorkoutApiException(0, "NETWORK_ERROR", "Không kết nối được. Giữ nguyên lần gửi để thử lại.") }

    suspend fun catalog(s: WorkoutSession): List<ExerciseType> = call {
        api(s).catalog("Bearer ${s.accessToken}").data.also { list ->
            requireValid(list.isNotEmpty() && list.all { it.id.isNotBlank() && it.name.isNotBlank() } && list.map { it.id }.distinct().size == list.size)
        }
    }
    suspend fun history(s: WorkoutSession, cursor: String?,from: String? = null,to: String? = null,q: String? = null,exercise: String? = null): WorkoutPage = call {
        api(s).history("Bearer ${s.accessToken}", cursor,from,to,q,exercise).data.also { page ->
            requireValid(page.timeZone == "Asia/Ho_Chi_Minh" && (page.nextCursor == null || page.nextCursor.isNotBlank()))
            requireValid(page.items.map { it.id }.distinct().size == page.items.size)
            page.items.forEach { w -> validateSummary(w.id,w.name,w.startedAt,w.recordedDurationSeconds,w.kind,w.status,w.source,w.durationBasis,w.timeZone,w.revision,w.overview) }
        }
    }
    suspend fun trainingCapture(s: WorkoutSession, id: String): TrainingCaptureStep =
        call { api(s).trainingCapture("Bearer ${s.accessToken}", id).data }
    suspend fun saveTrainingStep(s: WorkoutSession, id: String, index: Int, data: JsonObject) =
        call { api(s).saveTrainingStep("Bearer ${s.accessToken}", id, index, data).data }
    suspend fun detail(s: WorkoutSession, id: String): WorkoutDetail = call { api(s).detail("Bearer ${s.accessToken}", id).data.also(::validateDetail) }
    suspend fun create(s: WorkoutSession, key: String, payload: CreateWorkout): WorkoutDetail = call { api(s).create("Bearer ${s.accessToken}", key, payload).data.also(::validateDetail) }
    suspend fun context(s: WorkoutSession): WorkoutContext = call { api(s).context("Bearer ${s.accessToken}").data.also { requireValid(it.storageScope.matches(Regex("[a-f0-9]{64}"))) } }
    suspend fun update(s: WorkoutSession,id: String,revision: Int,key: String,payload: CreateWorkout): WorkoutDetail = call { api(s).update("Bearer ${s.accessToken}",id,"\"$revision\"",key,payload).data.also(::validateDetail) }
    suspend fun delete(s: WorkoutSession,id: String,revision: Int,key: String): DeletedWorkout = call { api(s).delete("Bearer ${s.accessToken}",id,"\"$revision\"",key).data.also { requireValid(it.deleted&&it.id==id) } }
    suspend fun drafts(s: WorkoutSession): List<ServerDraftSummary> = call { api(s).drafts("Bearer ${s.accessToken}").data.also { list -> requireValid(list.all { it.id.isNotBlank()&&it.revision>0 }&&list.map { it.id }.distinct().size==list.size) } }
    suspend fun draft(s: WorkoutSession,id: String): ServerWorkoutDraft = call { api(s).draft("Bearer ${s.accessToken}",id).data.also { requireValid(it.id==id&&it.revision>0) } }
    suspend fun saveDraft(s: WorkoutSession,id: String,revision: Int,key: String,form: WorkoutDraft): ServerWorkoutDraft = call { api(s).saveDraft("Bearer ${s.accessToken}",id,"\"$revision\"",key,SaveDraftRequest(form.copy(items=form.items.map { i->i.copy(pendingTimerId=null,sets=i.sets.map { it.copy(pendingCaptureId=null) }) }))).data.also { requireValid(it.id==id&&it.revision>0) } }
    suspend fun deleteDraft(s: WorkoutSession,id: String,revision: Int,key: String): DeletedWorkout = call { api(s).deleteDraft("Bearer ${s.accessToken}",id,"\"$revision\"",key).data.also { requireValid(it.deleted&&it.id==id) } }
    suspend fun completeDraft(s: WorkoutSession,id: String,revision: Int,key: String,payload: CreateWorkout): WorkoutDetail = call { api(s).completeDraft("Bearer ${s.accessToken}",id,"\"$revision\"",key,payload).data.also(::validateDetail) }
    suspend fun weekly(s: WorkoutSession,week: String): WeeklyWorkoutReport = call { api(s).weekly("Bearer ${s.accessToken}",week).data.also { w ->
        requireValid(w.weekStart==week&&w.days.size==7&&w.timeZone=="Asia/Ho_Chi_Minh"&&w.source in listOf("MANUAL","INTERNAL")&&w.days.all { it.workoutCount>=0&&it.recordedDurationSeconds>=0&&it.dataStatus==if(it.workoutCount>0)"RECORDED" else "NO_RECORDS" })
        requireValid(w.workoutCount==w.days.sumOf { it.workoutCount }&&w.recordedDurationSeconds==w.days.sumOf { it.recordedDurationSeconds }&&w.recordedDayCount==w.days.count { it.workoutCount>0 })
    } }
    suspend fun acquireMotion(s: WorkoutSession,body: MotionLeaseRequest): MotionLease = call { api(s).acquireMotion("Bearer ${s.accessToken}",body).data }
    suspend fun renewMotion(s: WorkoutSession,lease: MotionLease): MotionLease = call { api(s).renewMotion("Bearer ${s.accessToken}",lease.captureId,lease.leaseToken).data }
    suspend fun releaseMotion(s: WorkoutSession,lease: MotionLease) = call { api(s).releaseMotion("Bearer ${s.accessToken}",lease.captureId,lease.leaseToken).data }
}

private fun requireValid(condition: Boolean) {
    if (!condition) throw WorkoutApiException(0,"INVALID_RESPONSE","Phản hồi không đầy đủ. Hãy tải lại, không dùng kết quả thiếu.")
}

private fun validateSummary(id: String,name: String,startedAt: String,duration: Long,kind: String,status: String,source: String,basis: String,zone: String,revision: Int,overview: WorkoutOverview) {
    val validTime = try { Instant.parse(startedAt); true } catch (_: Exception) { false }
    requireValid(id.isNotBlank() && name.isNotBlank() && validTime && duration > 0 && kind == "INTERNAL_DETAIL" && status == "COMPLETED" && source in listOf("MANUAL","INTERNAL") && basis == "MANUAL" && zone == "Asia/Ho_Chi_Minh" && revision > 0 && overview.exerciseEntryCount > 0 && overview.exerciseTypeCount > 0 && overview.confirmedSetCount >= 0)
}

fun validateDetail(w: WorkoutDetail) {
    validateSummary(w.id,w.name,w.startedAt,w.recordedDurationSeconds,w.kind,w.status,w.source,w.durationBasis,w.timeZone,w.revision,w.overview)
    requireValid(w.items.size == w.overview.exerciseEntryCount && w.items.sumOf { it.sets.size } == w.overview.confirmedSetCount && w.items.map { it.id }.distinct().size == w.items.size)
    w.items.forEachIndexed { index, e ->
        requireValid(e.id.isNotBlank() && e.exerciseTypeId.isNotBlank() && e.exerciseNameSnapshot.isNotBlank() && e.position == index + 1)
        if (e.measurementModeSnapshot == MeasurementMode.CONTINUOUS_DURATION) requireValid((e.continuousDurationSeconds ?: 0) > 0 && e.sets.isEmpty())
        else {
            requireValid(e.continuousDurationSeconds == null && e.sets.isNotEmpty() && e.sets.map { it.id }.distinct().size == e.sets.size)
            e.sets.forEachIndexed { si, s ->
                requireValid(s.id.isNotBlank() && s.position == si + 1 && s.status == "CONFIRMED" && s.recordingMethod in listOf("MANUAL","CAMERA"))
                if(s.recordingMethod=="CAMERA")requireValid(s.analysis!=null&&ExerciseProfiles.supports(s.analysis.exerciseCode)&&s.analysis.repetitions.size==s.analysis.machineReps&&(s.analysis.measurement=="HOLD"||(s.recordedDurationSeconds==(s.analysis.activeDurationMs+999)/1000)))
                if (e.measurementModeSnapshot == MeasurementMode.REPS) requireValid(s.confirmedReps != null && s.confirmedReps >= 0 && (s.recordedDurationSeconds == null || s.recordedDurationSeconds > 0) && (s.confirmedReps > 0 || (s.recordedDurationSeconds ?: 0) > 0))
                else requireValid(s.confirmedReps == null && (s.recordedDurationSeconds ?: 0) > 0)
            }
        }
    }
}
