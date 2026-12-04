package com.winnix.base.ui.workout

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.winnix.base.data.workout.*
import com.winnix.base.domain.workout.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.UUID
import javax.inject.Inject
import com.winnix.base.domain.motion.MotionCaptureResult
import com.winnix.base.domain.motion.COACH_AUTO_EXERCISE
import com.winnix.base.domain.motion.COACH_MOTION_ALGORITHM
import com.winnix.base.domain.motion.coachExercises
import com.winnix.base.domain.motion.ActivityTimerResult
import com.winnix.base.data.motion.ActivityTimerStore
import com.winnix.base.data.motion.MotionCaptureStore

enum class WorkoutScreen { HISTORY, EDITOR, PICKER, REVIEW, DETAIL, DRAFTS, REPORT }
data class WorkoutUiState(
    val screen: WorkoutScreen = WorkoutScreen.HISTORY, val hasSession: Boolean = false,
    val loading: Boolean = false, val catalog: List<ExerciseType> = emptyList(),
    val history: List<WorkoutSummary> = emptyList(), val nextCursor: String? = null,
    val detail: WorkoutDetail? = null, val detailId: String? = null,
    val error: String? = null, val errorCode: String? = null,val fields: Map<String,String> = emptyMap(),val notice: String? = null,
    val hasRecovery: Boolean = false,val localIssue: Boolean = false,
    val drafts: List<ServerDraftSummary> = emptyList(),val report: WeeklyWorkoutReport? = null,
    val renderVersion: Int = 0,
    val combined: CombinedReport?=null,
)
data class WorkoutFilter(val from: String = "",val to: String = "",val q: String = "",val exerciseTypeId: String = "")

@HiltViewModel
class WorkoutViewModel @Inject constructor(
    private val repository: WorkoutRepository,val sessions: WorkoutSessionManager,private val local: WorkoutLocalStore,
    private val motionStore: MotionCaptureStore,private val timerStore: ActivityTimerStore,
) : ViewModel() {
    private val mutable=MutableStateFlow(WorkoutUiState())
    val uiState=mutable.asStateFlow()
    var draft: WorkoutDraft?=null;private set
    var review: CreateWorkout?=null;private set
    var metadata=DraftMetadata();private set
    var filters=WorkoutFilter();private set
    var week=mondayFor();private set
    var reportSource="ALL";private set
    fun reportSource(value: String){if(value in listOf("ALL","INTERNAL","HEALTH_CONNECT")){reportSource=value;redraw()}}
    private var pending: PendingWorkoutOperation?=null
    private var recovery: LocalWorkoutWorkspace?=null
    private var scope: String?=null
    val locked: Boolean get()=pending!=null||mutable.value.loading
    val awaitingConfirmation: Boolean get()=pending!=null
    val pendingKind: String? get()=pending?.kind
    private var active: WorkoutSession?=null
    private var requestJob: Job?=null
    private var generation=0
    private data class CameraTarget(val item: Int,val set: Int,val captureId: String,val generation: Int,val ownerScope: String,val coach: Boolean=false)
    private var cameraTarget: CameraTarget?=null
    private var serverScope: String?=null
    data class CameraLaunch(val exercise: String,val captureId: String,val ownerScope: String,val draftId: String?,val revision: Int?)
    init { viewModelScope.launch { sessions.session.collect { session ->
        generation++;requestJob?.cancel();active=session;scope=null;serverScope=null;cameraTarget=null;draft=null;review=null;pending=null;recovery=null;metadata=DraftMetadata();filters=WorkoutFilter();week=mondayFor()
        mutable.value=WorkoutUiState(hasSession=session!=null)
        if(session!=null)refresh()
    } } }
    private fun update(block: (WorkoutUiState)->WorkoutUiState){mutable.value=block(mutable.value)}
    private fun redraw(){update { it.copy(renderVersion=it.renderVersion+1) }}
    private fun failure(e: Exception){val api=e as? WorkoutApiException;update { it.copy(loading=false,error=e.message?:"Chưa thể xử lý. Hãy thử lại.",errorCode=api?.code,fields=api?.fields?:emptyMap()) }}
    private fun persist(){
        val key=scope?:return
        if(draft!=null||pending!=null){val ok=local.write(key,LocalWorkoutWorkspace(draft=draft,metadata=metadata,pending=pending));if(mutable.value.localIssue==ok)update { it.copy(localIssue=!ok) }}
    }
    private fun clearLocal(){
        val abandoned = metadata.pendingCoachCaptureId ?: recovery?.metadata?.pendingCoachCaptureId
        if (abandoned != null) serverScope?.let { motionStore.clear(it, abandoned) }
        scope?.let(local::clear);recovery=null;update { it.copy(hasRecovery=false,localIssue=false) }
    }
    fun discardRecovery(){if(mutable.value.loading)return;clearLocal()}
    fun restoreRecovery(){
        if(mutable.value.loading)return
        val saved=recovery?:return;draft=saved.draft;metadata=saved.metadata;pending=saved.pending;review=pending?.payload
        val screen=if(review!=null)WorkoutScreen.REVIEW else if(draft!=null)WorkoutScreen.EDITOR else WorkoutScreen.DETAIL
        update { it.copy(screen=screen,error=null,errorCode=null,notice="Đã khôi phục nội dung trên máy. Phần chưa gửi chưa có ở thiết bị khác.") }
    }
    fun refresh(loadMore: Boolean=false){
        val s=active?:return;if(mutable.value.loading||loadMore&&mutable.value.nextCursor==null)return
        val g=generation;val cursor=if(loadMore)mutable.value.nextCursor else null
        update { it.copy(loading=true,error=null,errorCode=null,fields=emptyMap()) }
        requestJob=viewModelScope.launch {try{
            val context=repository.context(s);val catalog=repository.catalog(s)
            val page=repository.history(s,cursor,filters.from.ifBlank { null },filters.to.takeIf { it.isNotBlank() }?.let { LocalDate.parse(it).plusDays(1).toString() },filters.q.ifBlank { null },filters.exerciseTypeId.ifBlank { null })
            if(g==generation){serverScope=context.storageScope;scope=local.scope(s.baseUrl,context.storageScope);recovery=local.read(scope!!);update { it.copy(loading=false,catalog=catalog,hasRecovery=recovery!=null,
                history=if(loadMore)(it.history+page.items).distinctBy { w->w.id } else page.items,nextCursor=page.nextCursor) }}
        }catch(e: CancellationException){throw e}catch(e: Exception){if(g==generation)failure(e)}}
    }
    private fun leaveEditor(){draft=null;review=null;pending=null;metadata=DraftMetadata()}
    fun history(){if(mutable.value.loading)return;leaveEditor();update { it.copy(screen=WorkoutScreen.HISTORY,error=null,errorCode=null,notice=null) };refresh()}
    fun start(){if(active==null||mutable.value.loading||mutable.value.catalog.isEmpty())return;if(recovery!=null&&draft==null){restoreRecovery();return};if(draft==null){draft=WorkoutDraft.new();metadata=DraftMetadata();persist()};update { it.copy(screen=WorkoutScreen.EDITOR,error=null,errorCode=null,fields=emptyMap(),notice=null) }}
    fun editDraft(block: (WorkoutDraft)->WorkoutDraft){if(!locked){draft=draft?.let(block);persist()}}
    fun editItems(block: (List<DraftExercise>)->List<DraftExercise>){editDraft { it.copy(items=block(it.items)) }}
    fun editItem(index: Int,block: (DraftExercise)->DraftExercise){editItems { items->items.mapIndexed { i,item->if(i==index)block(item)else item } }}
    fun editSet(index: Int,si: Int,block: (DraftSet)->DraftSet){editItem(index){it.copy(sets=it.sets.mapIndexed { i,set->if(i==si)block(set)else set })}}
    fun prepareCamera(index: Int,si: Int): CameraLaunch? {
        if(locked)return null;val form=draft?:return null;val item=form.items.getOrNull(index)?:return null;val set=item.sets.getOrNull(si)?:return null
        if (metadata.pendingCoachCaptureId != null) {
            failure(IllegalArgumentException("Hoàn tất hoặc bỏ hiệp HLV đang dở trước khi mở camera khác."))
            return null
        }
        val exercise=mutable.value.catalog.find { it.id==item.exerciseTypeId }?:return null
        if(!exercise.cameraAvailable||set.analysis!=null)return null
        val owner=serverScope?:return null;val captureId=set.pendingCaptureId?:UUID.randomUUID().toString()
        editSet(index,si){it.copy(pendingCaptureId=captureId)}
        cameraTarget=CameraTarget(index,si,captureId,generation,owner)
        return CameraLaunch(exercise.code,captureId,owner,metadata.draftId,metadata.draftId?.let { metadata.draftRevision })
    }
    fun prepareTimer(index: Int): CameraLaunch? {
        if(locked)return null;val item=draft?.items?.getOrNull(index)?:return null
        if (metadata.pendingCoachCaptureId != null) {
            failure(IllegalArgumentException("Hoàn tất hoặc bỏ hiệp HLV đang dở trước khi dùng đồng hồ."))
            return null
        }
        val type=mutable.value.catalog.find {it.id==item.exerciseTypeId}?:return null
        if(type.measurementMode!=MeasurementMode.CONTINUOUS_DURATION||item.timer!=null)return null
        val owner=serverScope?:return null;val captureId=item.pendingTimerId?:UUID.randomUUID().toString()
        editItem(index){it.copy(pendingTimerId=captureId)};cameraTarget=CameraTarget(index,-1,captureId,generation,owner)
        return CameraLaunch(type.code,captureId,owner,metadata.draftId,metadata.draftId?.let {metadata.draftRevision})
    }
    fun prepareCoach(): CameraLaunch? {
        if (locked || cameraTarget != null) return null
        val owner = serverScope ?: return null
        val fresh = draft == null && recovery == null
        if (draft == null) start()
        val form = draft ?: return null
        if (metadata.pendingCoachCaptureId == null && hasPendingCapture()) {
            failure(IllegalArgumentException("Xử lý hiệp camera hoặc đồng hồ đang dở trước khi tập cùng HLV."))
            return null
        }
        if (form.items.sumOf { it.sets.size } >= 500 || form.items.size >= 50) {
            failure(IllegalArgumentException("Buổi tập đã đạt giới hạn. Hãy lưu buổi này rồi bắt đầu buổi mới."))
            return null
        }
        val captureId = metadata.pendingCoachCaptureId ?: UUID.randomUUID().toString()
        metadata = metadata.copy(pendingCoachCaptureId = captureId, autoCoachDuration = fresh || metadata.autoCoachDuration)
        if (fresh) draft = form.copy(name = "Buổi camera tự nhận diện").withSuggestedDuration(60)
        persist()
        cameraTarget = CameraTarget(-1, -1, captureId, generation, owner, coach = true)
        redraw()
        return CameraLaunch(COACH_AUTO_EXERCISE, captureId, owner, metadata.draftId, metadata.draftId?.let { metadata.draftRevision })
    }

    fun discardPendingCoach() {
        if (locked) return
        val id = metadata.pendingCoachCaptureId ?: return
        serverScope?.let { motionStore.clear(it, id) }
        metadata = metadata.copy(pendingCoachCaptureId = null)
        persist()
        redraw()
    }

    private fun appendCoachSet(target: CameraTarget, result: MotionCaptureResult) {
        val form = draft ?: return
        val type = mutable.value.catalog.firstOrNull { it.code == result.analysis.exerciseCode && it.code in coachExercises }
        if (metadata.pendingCoachCaptureId != target.captureId || type == null ||
            result.analysis.algorithmVersion != COACH_MOTION_ALGORITHM) {
            failure(IllegalArgumentException("Hiệp HLV không khớp với bản nháp đang mở."))
            return
        }
        val newSet = DraftSet(reps = result.confirmedReps.toString(),
            seconds = ((result.analysis.activeDurationMs + 999) / 1000).toString(), analysis = result.analysis)
        val last = form.items.lastOrNull()
        val items = if (last != null && last.exerciseTypeId == type.id && last.sets.size < 50)
            form.items.dropLast(1) + last.copy(sets = last.sets + newSet)
        else if (form.items.size < 50) form.items + DraftExercise(type.id, sets = listOf(newSet))
        else {
            failure(IllegalArgumentException("Đã đủ 50 lượt bài. Xóa một lượt hoặc lưu hiệp vào buổi khác."))
            return
        }
        val updated = form.copy(items = items)
        val recorded = items.sumOf { (it.continuousSeconds.toLongOrNull() ?: 0L) +
            it.sets.sumOf { set -> set.seconds.toLongOrNull() ?: 0L } }
        draft = if (metadata.autoCoachDuration && form.usesSuggestedDuration()) updated.withSuggestedDuration(recorded.coerceAtLeast(1))
            else updated
        metadata = metadata.copy(pendingCoachCaptureId = null)
        cameraTarget = null
        review = null
        persist()
        if (!mutable.value.localIssue) motionStore.clear(target.ownerScope, target.captureId)
        update { it.copy(screen = WorkoutScreen.EDITOR, notice = "Đã thêm hiệp ${type.name}. Tập hiệp tiếp hoặc hoàn tất để xem kcal.") }
    }
    fun applyTimer(result: ActivityTimerResult){
        val target=cameraTarget?:return;val item=draft?.items?.getOrNull(target.item)
        if(target.generation!=generation||target.ownerScope!=serverScope||item?.pendingTimerId!=result.timer.captureId||target.captureId!=result.timer.captureId||mutable.value.catalog.find {it.id==item.exerciseTypeId}?.code!=result.timer.exerciseCode){failure(IllegalArgumentException("Không còn đúng hoạt động/tài khoản để nhận đồng hồ."));return}
        editItem(target.item){it.copy(continuousSeconds=result.confirmedSeconds.toString(),timer=result.timer,pendingTimerId=null)}
        timerStore.clear(target.ownerScope,target.captureId);cameraTarget=null;redraw()
    }
    fun cameraCancelled(discardedId: String?=null){
        val target=cameraTarget?:return
        if(discardedId==target.captureId&&target.generation==generation){if(target.coach)discardPendingCoach()else if(target.set<0){editItem(target.item){it.copy(pendingTimerId=null)};timerStore.clear(target.ownerScope,target.captureId)}else{editSet(target.item,target.set){it.copy(pendingCaptureId=null)};motionStore.clear(target.ownerScope,target.captureId)}}
        cameraTarget=null;redraw()
    }
    fun applyCamera(result: MotionCaptureResult){
        val target=cameraTarget
        if(target==null||target.generation!=generation||target.ownerScope!=serverScope||result.analysis.captureId!=target.captureId){failure(IllegalArgumentException("Không còn đúng bản nhập/tài khoản để nhận hiệp. Khôi phục bản nháp rồi mở lại camera ở đúng hiệp."));return}
        if (target.coach) {
            appendCoachSet(target, result)
            return
        }
        val item=draft?.items?.getOrNull(target.item);val set=item?.sets?.getOrNull(target.set)
        if(set?.pendingCaptureId!=target.captureId||mutable.value.catalog.find { it.id==item.exerciseTypeId }?.code!=result.analysis.exerciseCode){failure(IllegalArgumentException("Bài/hiệp đang nhập đã thay đổi."));return}
        editSet(target.item,target.set){it.copy(reps=if(result.analysis.measurement=="HOLD")""else result.confirmedReps.toString(),seconds=(result.confirmedHoldSeconds?:((result.analysis.activeDurationMs+999)/1000)).toString(),analysis=result.analysis,pendingCaptureId=null)}
        motionStore.clear(target.ownerScope,target.captureId);cameraTarget=null;review=null
        update { it.copy(screen=WorkoutScreen.EDITOR,notice="Đã nhận hiệp camera. Bạn có thể thêm hiệp, đổi bài rồi hoàn tất buổi.") }
    }
    fun picker(){if(!locked)update { it.copy(screen=WorkoutScreen.PICKER) }}
    fun editor(){if(!locked)update { it.copy(screen=WorkoutScreen.EDITOR,error=null,errorCode=null,fields=emptyMap()) }}
    fun editorRefresh(){if(!locked)redraw()}
    fun choose(type: ExerciseType){if(locked||(draft?.items?.size?:0)>=50)return;editItems { it+DraftExercise(type.id,sets=if(type.measurementMode==MeasurementMode.CONTINUOUS_DURATION)emptyList()else listOf(DraftSet())) };editor()}
    fun addSet(index: Int){editItem(index){if(it.sets.size>=50)it else it.copy(sets=it.sets+DraftSet())};redraw()}
    fun removeSet(index: Int,si: Int){editItem(index){it.copy(sets=it.sets.filterIndexed { i,_->i!=si })};redraw()}
    fun removeItem(index: Int){editItems { it.filterIndexed { i,_->i!=index } };redraw()}
    fun showReview(){if(locked)return;if(hasPendingCapture()){failure(IllegalArgumentException("Xác nhận hoặc bỏ lần ghi camera/đồng hồ đang dở trước khi lưu buổi."));return};try{review=draft?.toRequest(mutable.value.catalog)?:return;update { it.copy(screen=WorkoutScreen.REVIEW,error=null,errorCode=null,fields=emptyMap()) }}catch(e: WorkoutInputException){update { it.copy(error=e.message,fields=mapOf(e.field to e.message)) }}}
    private fun hasPendingCapture()=metadata.pendingCoachCaptureId!=null||draft?.items?.any {i->i.pendingTimerId!=null||i.sets.any {it.pendingCaptureId!=null}}==true
    fun openDetail(id: String,savedNotice: String?=null){
        val s=active?:return;if(mutable.value.loading)return;val g=generation
        update { it.copy(screen=WorkoutScreen.DETAIL,loading=true,detail=null,detailId=id,error=null,errorCode=null,fields=emptyMap(),notice=savedNotice) }
        requestJob=viewModelScope.launch {try{val result=repository.detail(s,id);if(g==generation)update { it.copy(loading=false,detail=result) }}catch(e: CancellationException){throw e}catch(e: Exception){if(g==generation)failure(e)}}
    }
    fun editWorkout(){if(locked)return;val current=mutable.value.detail?:return;clearLocal();draft=current.toDraft();metadata=DraftMetadata(editId=current.id,editRevision=current.revision);persist();update { it.copy(screen=WorkoutScreen.EDITOR,error=null,errorCode=null,notice="Đang sửa phiên bản ${current.revision}; chưa cập nhật buổi trên hệ thống.") }}
    fun save(){
        if(mutable.value.loading)return
        if(pending!=null){execute(pending!!);return}
        val body=review?:return
        val kind=if(metadata.editId!=null)"update" else if(metadata.draftId!=null)"complete" else "create"
        val path=if(kind=="update")"/workouts/${metadata.editId}" else if(kind=="complete")"/workout-drafts/${metadata.draftId}/complete" else "/workouts"
        execute(PendingWorkoutOperation(kind,UUID.randomUUID().toString(),path,if(kind=="update")metadata.editRevision else if(kind=="complete")metadata.draftRevision else null,body))
    }
    fun saveServerDraft(){
        if (metadata.pendingCoachCaptureId != null) {
            failure(IllegalArgumentException("Hoàn tất hoặc bỏ hiệp HLV đang dở trước khi lưu bản nháp lên hệ thống."))
            return
        }
        if(locked||metadata.editId!=null)return;val form=draft?:return
        if(hasPendingCapture()){failure(IllegalArgumentException("Xác nhận hoặc bỏ lần ghi đang dở trước khi lưu nháp lên hệ thống. Phần đang ghi vẫn giữ trên máy."));return}
        val id=metadata.draftId?:UUID.randomUUID().toString();metadata=metadata.copy(draftId=id)
        execute(PendingWorkoutOperation("draft-save",UUID.randomUUID().toString(),"/workout-drafts/$id",metadata.draftRevision,form=form))
    }
    fun retryPending(){pending?.let(::execute)}
    private fun execute(op: PendingWorkoutOperation){
        val s=active?:return;if(mutable.value.loading)return;val g=generation
        pending=op;persist();update { it.copy(loading=true,error=null,errorCode=null,fields=emptyMap()) }
        requestJob=viewModelScope.launch {try{
            val id=op.path.split('/').getOrNull(2).orEmpty()
            if(op.kind=="draft-save"){
                val saved=repository.saveDraft(s,id,op.revision!!,op.key,op.form!!)
                if(g!=generation)return@launch
                draft=saved.form;metadata=DraftMetadata(draftId=saved.id,draftRevision=saved.revision);pending=null;persist()
                update { it.copy(loading=false,notice="Đã lưu nháp lên hệ thống. Có thể mở trên Android/web; chưa tính báo cáo.") }
            }else if(op.kind=="delete"||op.kind=="draft-delete"){
                if(op.kind=="delete")repository.delete(s,id,op.revision!!,op.key)else repository.deleteDraft(s,id,op.revision!!,op.key)
                if(g!=generation)return@launch
                clearLocal();leaveEditor();update { it.copy(loading=false,notice="Đã xóa. Nhật ký và báo cáo dùng dữ liệu mới.") }
                if(op.kind=="delete")history()else showDrafts()
            }else{
                val saved=when(op.kind){"update"->repository.update(s,id,op.revision!!,op.key,op.payload!!);"complete"->repository.completeDraft(s,id,op.revision!!,op.key,op.payload!!);else->repository.create(s,op.key,op.payload!!)}
                if(g!=generation)return@launch
                clearLocal();leaveEditor();update { it.copy(loading=false,detail=saved,detailId=saved.id,screen=WorkoutScreen.DETAIL) };openDetail(saved.id,if(op.kind=="update")"Đã cập nhật buổi tập."else "Đã lưu buổi tập.")
            }
        }catch(e: CancellationException){throw e}catch(e: Exception){if(g==generation){val api=e as? WorkoutApiException;if(api?.status in listOf(400,404,410,413,422,428)||api?.code in listOf("REVISION_CONFLICT","DRAFT_CONTROLLED_BY_CAMERA","ANALYSIS_IMMUTABLE")){pending=null;if(draft==null)clearLocal()else persist()};failure(e)}}}
    }
    fun showDrafts(){
        val s=active?:return;if(mutable.value.loading)return;leaveEditor();val g=generation
        update { it.copy(screen=WorkoutScreen.DRAFTS,loading=true,error=null,errorCode=null,drafts=emptyList()) }
        requestJob=viewModelScope.launch {try{val result=repository.drafts(s);if(g==generation){recovery=scope?.let(local::read);update { it.copy(loading=false,drafts=result,hasRecovery=recovery!=null) }}}catch(e: CancellationException){throw e}catch(e: Exception){if(g==generation)failure(e)}}
    }
    fun openDraft(id: String){
        val s=active?:return;if(mutable.value.loading)return;val g=generation;update { it.copy(loading=true,error=null,errorCode=null) }
        requestJob=viewModelScope.launch {try{val saved=repository.draft(s,id);if(g==generation){clearLocal();draft=saved.form;metadata=DraftMetadata(draftId=id,draftRevision=saved.revision);pending=null;review=null;persist();update { it.copy(loading=false,screen=WorkoutScreen.EDITOR,notice="Bản nháp hệ thống · phiên bản ${saved.revision}") }}}catch(e: CancellationException){throw e}catch(e: Exception){if(g==generation)failure(e)}}
    }
    fun deleteWorkout(){val w=mutable.value.detail?:return;if(locked)return;if(recovery!=null){failure(IllegalArgumentException("Hãy xử lý nội dung giữ trên máy trước khi xóa buổi khác."));return};execute(PendingWorkoutOperation("delete",UUID.randomUUID().toString(),"/workouts/${w.id}",w.revision))}
    fun deleteDraft(d: ServerDraftSummary){if(locked)return;if(recovery!=null){failure(IllegalArgumentException("Hãy xử lý nội dung giữ trên máy trước khi xóa nháp hệ thống."));return};execute(PendingWorkoutOperation("draft-delete",UUID.randomUUID().toString(),"/workout-drafts/${d.id}",d.revision))}
    fun reloadConflict(){val id=metadata.editId;if(id!=null){clearLocal();leaveEditor();openDetail(id)}else metadata.draftId?.let(::openDraft)?:mutable.value.detailId?.let(::openDetail)}
    fun applyFilters(value: WorkoutFilter){
        try{require(value.from.isBlank()==value.to.isBlank());if(value.from.isNotBlank()){require(LocalDate.parse(value.from)<=LocalDate.parse(value.to))}}catch(_: Exception){failure(IllegalArgumentException("Chọn đủ hai ngày YYYY-MM-DD hợp lệ, từ ngày không sau đến ngày."));return}
        filters=value;refresh()
    }
    fun showReport(date: String=week){
        val s=active?:return;if(mutable.value.loading)return;week=try{mondayFor(date)}catch(_: Exception){failure(IllegalArgumentException("Chọn ngày hợp lệ."));return};leaveEditor();val g=generation
        update { it.copy(screen=WorkoutScreen.REPORT,loading=true,error=null,errorCode=null,report=null,combined=null) }
        requestJob=viewModelScope.launch {try{val result=repository.weekly(s,week);val combined=repository.combined(s,week);if(g==generation)update { it.copy(loading=false,report=result,combined=combined) }}catch(e: CancellationException){throw e}catch(e: Exception){if(g==generation)failure(e)}}
    }
    fun openReportDay(date: String){filters=WorkoutFilter(from=date,to=date);history()}
}
