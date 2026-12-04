package com.winnix.base.ui.motion

import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.winnix.base.data.motion.MotionCaptureStore
import com.winnix.base.data.workout.WorkoutRepository
import com.winnix.base.data.workout.WorkoutSession
import com.winnix.base.data.workout.WorkoutSessionManager
import com.winnix.base.domain.motion.*
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject

data class MotionCaptureUi(val display: MotionDisplay?=null,val loading: Boolean=true,val error: String?=null,val recovered: Boolean=false,val modelReady: Boolean=false,val identityValid: Boolean=false,val analysis: MotionAnalysis?=null,val arming: Boolean=false,val countdown: Int?=null,val observationHint: String?=null,val coachExercise: String?=null)
@HiltViewModel
class MotionCaptureViewModel @Inject constructor(private val repository: WorkoutRepository,private val sessions: WorkoutSessionManager,private val store: MotionCaptureStore): ViewModel() {
    private val mutable=MutableStateFlow(MotionCaptureUi())
    val uiState=mutable.asStateFlow()
    private var engine: MotionEngine?=null
    private var identity: WorkoutSession?=null
    private var owner=""
    private var capture=""
    private var exercise="squat"
    private var coaching = false
    private var guidedCoach = false
    private var manualCoachExercise = false
    private val recognition = CoachRecognition()
    private var model=MotionModels.lite
    private var facing="BACK"
    private var draftId: String?=null
    private var draftRevision: Int?=null
    private var lease: MotionLease?=null
    private var heartbeat: Job?=null
    private var armingJob: Job?=null
    private var readiness=PoseReadinessGate()
    private var releasing: Job?=null
    private var busy=false
    private var initialized=false
    private var lastSaved=0L
    private var lastPublished=0L
    init { viewModelScope.launch { sessions.session.collect { current->if(identity!=null&&current!=identity){pause();mutable.value=mutable.value.copy(identityValid=false,error="Tài khoản đã thay đổi. Quay lại nhật ký trước khi ghi tiếp.");release()} } } }
    fun initialize(code: String,id: String,scope: String,parentDraft: String?,revision: Int?,guided: Boolean=false) {
        if(initialized)return;initialized=true;guidedCoach=guided&&code in coachExercises;coaching=guidedCoach||code==COACH_AUTO_EXERCISE;exercise=code;capture=id;owner=scope;draftId=parentDraft;draftRevision=revision
        viewModelScope.launch {
            try {
                require(coaching || ExerciseProfiles.supports(code));val session=sessions.session.value?:error("Mở phiên đăng nhập trước khi dùng camera.")
                val context=repository.context(session);check(context.storageScope==scope){"Phạm vi tài khoản đã thay đổi."};identity=session
                val restored=store.read(scope,id)?.takeIf {
                    if (coaching) it.exerciseCode in coachExercises && (!guidedCoach || it.exerciseCode==code) && it.algorithmVersion == COACH_MOTION_ALGORITHM
                    else it.exerciseCode == code && it.algorithmVersion != COACH_MOTION_ALGORITHM
                }
                if(restored!=null){model=MotionModels.find(restored.modelId);facing=restored.cameraFacing}
                if (restored != null || !coaching || guidedCoach) {
                    exercise = restored?.exerciseCode ?: code
                    readiness = PoseReadinessGate(exercise)
                    engine = MotionEngine(restored ?: newSnapshot())
                }
                mutable.value=MotionCaptureUi(display=engine?.display(now()),loading=false,recovered=restored!=null,identityValid=true,
                    analysis=engine?.analysis(),coachExercise=exercise.takeIf { coaching && it in coachExercises })
            }catch(e: Exception){mutable.value=mutable.value.copy(loading=false,error=e.message?:"Chưa mở được phiên ghi camera.")}
        }
    }
    fun selectedModel()=model
    fun cameraFacing()=facing
    fun canChangeSetup()=mutable.value.identityValid&&!busy&&!mutable.value.arming&&
        (engine?.display(now())?.phase == CapturePhase.READY || coaching && engine == null)
    @Synchronized fun changeSetup(modelId: String=model.id,cameraFacing: String=facing): Boolean {
        if(!canChangeSetup())return false;model=MotionModels.find(modelId);facing=cameraFacing
        recognition.reset()
        readiness.reset()
        if (coaching && !manualCoachExercise && !guidedCoach) setCoachExercise(null)
        else engine = MotionEngine(newSnapshot())
        mutable.value=mutable.value.copy(display=engine?.display(now()),modelReady=false,error=null);return true
    }
    private fun newSnapshot() = MotionSnapshot(capture, exercise, model.id, facing,
        algorithmVersion = if (coaching) COACH_MOTION_ALGORITHM else CURRENT_MOTION_ALGORITHM)

    @Synchronized fun selectCoachExercise(code: String?) {
        if (!coaching || guidedCoach || !canChangeSetup() || (code != null && code !in coachExercises)) return
        manualCoachExercise = code != null
        recognition.reset()
        setCoachExercise(code)
    }

    private fun setCoachExercise(code: String?) {
        exercise = code ?: COACH_AUTO_EXERCISE
        engine = if (code == null) null else MotionEngine(newSnapshot())
        readiness = PoseReadinessGate(code ?: "squat")
        mutable.value = mutable.value.copy(display = engine?.display(now()), coachExercise = code, observationHint = null)
    }
    fun modelReady(){mutable.value=mutable.value.copy(modelReady=true,error=null)}
    fun cameraError(message: String){pause();mutable.value=mutable.value.copy(error=message,modelReady=false)}
    @Synchronized fun startOrResume(){
        if(busy||!mutable.value.identityValid||!mutable.value.modelReady)return
        val session=identity?:return;val current=engine?:return
        if(current.display(now()).phase !in listOf(CapturePhase.READY,CapturePhase.PAUSED))return
        busy=true;mutable.value=mutable.value.copy(loading=true,error=null)
        armingJob=viewModelScope.launch {try {
            lease=repository.acquireMotion(session,MotionLeaseRequest(capture,store.controllerId,draftId,draftRevision))
            if(sessions.session.value!=session){release();return@launch}
            mutable.value=mutable.value.copy(loading=false,arming=true,countdown=null)
            heartbeat?.cancel()
            heartbeat=viewModelScope.launch {while(isActive){delay(20000);try{lease=repository.renewMotion(session,lease?:break)}catch(e: Exception){if(e is CancellationException)throw e;pause();mutable.value=mutable.value.copy(error="Không giữ được quyền điều khiển. Kết nối lại rồi tiếp tục.");break}}}
            val deadline=now()+45000
            while(isActive){
                if(now()>deadline){release();error("Chưa nhận được tư thế bắt đầu. Đặt máy nhìn ngang, thấy đủ các khớp rồi thử lại.")}
                if(!readiness.ready(now())){mutable.value=mutable.value.copy(countdown=null);delay(100);continue}
                var stable=true
                for(number in 3 downTo 1){
                    mutable.value=mutable.value.copy(countdown=number)
                    repeat(10){delay(100);if(!readiness.ready(now()))stable=false}
                    if(!stable)break
                }
                if(stable){current.start(now(), preflightReady=coaching);save();publish();break}
            }
        }catch(e: Exception){if(e is CancellationException)throw e;mutable.value=mutable.value.copy(error=e.message?:"Chưa lấy được quyền điều khiển camera.")}
        finally{busy=false;mutable.value=mutable.value.copy(loading=false,arming=false,countdown=null)}}
    }
    @Synchronized fun onPose(observation: PoseObservation){
        if (coaching && !guidedCoach && mutable.value.identityValid && !manualCoachExercise && !busy &&
            (engine == null || engine?.display(now())?.phase == CapturePhase.READY)) {
            val recognized = recognition.observe(observation)
            if (recognized != null && recognized != exercise) setCoachExercise(recognized)
        }
        val current=engine?:return;val before=current.display(now()).repetitions
        val inspected=if (coaching) inspectCoachPose(observation,exercise,null) else PoseFeatures.inspect(observation,exercise,null)
        val otherExercise = if (guidedCoach)
            recognition.observe(observation)?.takeIf { it != exercise } else null
        if (otherExercise != null) {
            readiness.reset()
            val display = current.feed(observation.timestampMs, null, observation.inferenceMs, issue = PoseIssue.NEED_SIDE_VIEW)
            val hint = "Đang quan sát ${ExerciseProfiles.find(otherExercise).name}. Vào tư thế ${ExerciseProfiles.find(exercise).name} cho hiệp này."
            mutable.value = mutable.value.copy(observationHint = hint, display = display.copy(message = hint))
            return
        }
        readiness.observe(observation.timestampMs,inspected.features)
        if (coaching && !guidedCoach && current.display(now()).phase == CapturePhase.READY && !busy && !manualCoachExercise &&
            inspected.features == null && observation.timestampMs - lastPublished > 450) {
            setCoachExercise(null)
            return
        }
        val display=current.observe(observation)
        if(display.repetitions!=before||now()-lastSaved>=5000 && (!coaching || display.phase==CapturePhase.RUNNING))save()
        if(display.repetitions!=before||now()-lastPublished>=150){lastPublished=now();mutable.value=mutable.value.copy(display=display,observationHint=if(inspected.features==null)poseIssueMessage(inspected.issue,exercise)else if(!ExerciseProfiles.ready(exercise,inspected.features))"Trở về tư thế trên, duỗi tay/chân và giữ ổn định để bắt đầu."else "Đã thấy tư thế trên. Giữ ổn định để nghe đếm ngược.")}
    }
    fun pause(){if(busy||mutable.value.arming){armingJob?.cancel();release()};readiness.reset();engine?.pause(now());save();publish()}
    fun onBackground(){pause();heartbeat?.cancel()}
    fun finish(){val current=engine?:return;current.finish(now());save();release();mutable.value=mutable.value.copy(display=current.display(now()),analysis=current.analysis())}
    private fun save(){val snapshot=engine?.snapshot(now())?:return;if(owner.isBlank()||coaching&&snapshot.phase==CapturePhase.READY)return;lastSaved=now();if(!store.write(owner,snapshot))mutable.value=mutable.value.copy(error="Chưa giữ được hiệp trên máy. Hoàn tất và xác nhận trước khi đóng ứng dụng.")}
    private fun publish(){mutable.value=mutable.value.copy(display=engine?.display(now()))}
    fun confirm(reps: String): MotionCaptureResult? {
        if(!mutable.value.identityValid||sessions.session.value!=identity)return null
        val analysis=engine?.analysis()?:return null;val count=reps.toLongOrNull()
        if(count==null||count<0||count>9_007_199_254_740_991L){mutable.value=mutable.value.copy(error="Nhập số lần xác nhận là số nguyên không âm.");return null}
        return if(analysis.measurement=="HOLD"){if(count<1){mutable.value=mutable.value.copy(error="Thời gian xác nhận cần ít nhất 1 giây.");null}else MotionCaptureResult(analysis,0,count)}else MotionCaptureResult(analysis,count)
    }
    fun discard(){release();if(owner.isNotBlank()&&capture.isNotBlank())store.clear(owner,capture)}
    suspend fun waitForRelease(){releasing?.join()}
    private fun release(){heartbeat?.cancel();val old=lease;lease=null;val session=identity;if(old!=null&&session!=null)releasing=viewModelScope.launch {runCatching { repository.releaseMotion(session,old) }} }
    private fun now()=SystemClock.elapsedRealtime()
}
