package com.winnix.base.data.health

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
import com.winnix.base.data.workout.*
import java.time.Instant

class HealthWorkoutReader(private val context: Context){
    val permissions get()=setOf(HealthPermission.getReadPermission(ExerciseSessionRecord::class))
    fun status()=if(Build.VERSION.SDK_INT<28)HealthConnectClient.SDK_UNAVAILABLE else HealthConnectClient.getSdkStatus(context)
    private fun client(): HealthConnectClient {check(status()==HealthConnectClient.SDK_AVAILABLE){"Health Connect chưa sẵn sàng trên thiết bị."};return HealthConnectClient.getOrCreate(context)}
    suspend fun granted()=status()==HealthConnectClient.SDK_AVAILABLE&&client().permissionController.getGrantedPermissions().containsAll(permissions)
    private fun record(r: ExerciseSessionRecord): HealthSourceRecord {
        val code=when(r.exerciseType){ExerciseSessionRecord.EXERCISE_TYPE_WALKING->"walking";ExerciseSessionRecord.EXERCISE_TYPE_RUNNING->"running";ExerciseSessionRecord.EXERCISE_TYPE_BIKING,ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY->"cycling";else->"other"}
        return HealthSourceRecord(r.metadata.id,r.metadata.dataOrigin.packageName,r.metadata.lastModifiedTime.toString(),r.title?.take(120)?:when(code){"walking"->"Đi bộ";"running"->"Chạy bộ";"cycling"->"Đạp xe";else->"Hoạt động khác"},code,r.startTime.toString(),r.endTime.toString())
    }
    suspend fun preview(from: Instant,to: Instant,local: HealthLocalState,reserveChangesToken: Boolean=true): List<HealthSourceRecord> {
        check(granted()){"Chưa có quyền đọc buổi tập."};if(local.value.changesToken==null&&reserveChangesToken)local.save(local.value.copy(changesToken=client().getChangesToken(ChangesTokenRequest(recordTypes=setOf(ExerciseSessionRecord::class)))))
        val records=mutableListOf<HealthSourceRecord>();var token: String?=null
        do{val page=client().readRecords(ReadRecordsRequest(ExerciseSessionRecord::class,TimeRangeFilter.between(from,to),pageToken=token));records+=page.records.filter {it.metadata.dataOrigin.packageName!=context.packageName}.map(::record);token=page.pageToken}while(token!=null)
        return records.distinctBy {it.origin+":"+it.recordId}.sortedByDescending {it.startedAt}
    }
    suspend fun refresh(session: WorkoutSession,repository: WorkoutRepository,local: HealthLocalState,approved: Set<String>){
        check(granted()){"Quyền đọc đã bị thu hồi. Bản sao cũ không có nghĩa nguồn đã bị xóa."}
        val scope=local.value.scopeId;val known=mutableSetOf<String>();var cursor: String?=null
        do{val page=repository.healthImports(session,scope,cursor);known+=page.items.map {it.recordId};cursor=page.nextCursor}while(cursor!=null)
        suspend fun reconcile(){
            repository.healthConnection(session,HealthConnectionRequest(scope,"GRANTED",unverified=true))
            val reserved=client().getChangesToken(ChangesTokenRequest(recordTypes=setOf(ExerciseSessionRecord::class)))
            val records=preview(Instant.now().minusSeconds(30*86400),Instant.now(),local,reserveChangesToken=false).filter {it.recordId in known&&it.origin in approved}
            for(batch in records.chunked(200))repository.syncHealth(session,HealthSyncRequest(scope,batch,emptyList()))
            local.save(local.value.copy(changesToken=reserved))
        }
        var token=local.value.changesToken
        if(token==null){if(known.isNotEmpty())reconcile()else{token=client().getChangesToken(ChangesTokenRequest(recordTypes=setOf(ExerciseSessionRecord::class)));local.save(local.value.copy(changesToken=token))};return}
        while(true){
            val page=client().getChanges(token!!)
            if(page.changesTokenExpired){
                reconcile();return
            }
            val updates=page.changes.filterIsInstance<UpsertionChange>().mapNotNull {(it.record as? ExerciseSessionRecord)?.let(::record)}.filter {it.recordId in known&&it.origin in approved}
            val deleted=page.changes.filterIsInstance<DeletionChange>().map {it.recordId}.filter {it in known}
            val size=maxOf(updates.size,deleted.size)
            for(index in 0 until size step 200)repository.syncHealth(session,HealthSyncRequest(scope,updates.drop(index).take(200),deleted.drop(index).take(200)))
            // Advance only after every backend acknowledgement; retrying an unacknowledged page is safe.
            token=page.nextChangesToken;local.save(local.value.copy(changesToken=token))
            if(!page.hasMore)return
        }
    }
}
