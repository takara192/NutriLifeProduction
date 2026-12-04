package com.winnix.base.ui.motion

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.Bundle
import android.os.SystemClock
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.winnix.base.ui.components.NutriMateOverlay
import com.winnix.base.ui.components.nutriChoice
import com.winnix.base.BuildConfig
import com.winnix.base.R
import com.winnix.base.data.motion.PoseProcessor
import com.winnix.base.databinding.ActivityMotionCaptureBinding
import com.winnix.base.domain.motion.*
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

@AndroidEntryPoint
class MotionCaptureActivity: AppCompatActivity() {
    private lateinit var binding: ActivityMotionCaptureBinding
    private val viewModel: MotionCaptureViewModel by viewModels()
    private val executor=Executors.newSingleThreadExecutor()
    private var processor: PoseProcessor?=null
    private var cameraProvider: ProcessCameraProvider?=null
    private var boundModel: String?=null
    private var lastPhase: CapturePhase?=null
    private var profile=ExerciseProfiles.find("squat")
    private var coaching = false
    private var guidedTarget = 0
    private var reachedGuidedTarget = false
    private var guidedArmed = false
    private var lastCoachCueAt = Long.MIN_VALUE
    private var lastHoldCue=0L
    private var permissionRequested=false
    private lateinit var audio: MotionAudio
    private var lastSpokenCount=0
    private var lastCountdown: Int?=null
    private var lastArming=false
    private var lastWarningAt=0L
    val processedFrames=AtomicInteger(0)
    private val permission=registerForActivityResult(ActivityResultContracts.RequestPermission()){granted->if(granted)bindCamera()else viewModel.cameraError("Chưa có quyền camera. Có thể quay lại và nhập kết quả bằng tay.")}
    override fun onCreate(savedInstanceState: Bundle?){
        super.onCreate(savedInstanceState);binding=ActivityMotionCaptureBinding.inflate(layoutInflater);setContentView(binding.root)
        audio=MotionAudio(this);binding.audioEnabled.setOnCheckedChangeListener {_,checked->audio.enabled=checked;if(!checked)audio.stop()}
        ViewCompat.setOnApplyWindowInsetsListener(binding.captureRoot){view,insets->val safe=insets.getInsets(WindowInsetsCompat.Type.systemBars());view.setPadding(16+safe.left,16+safe.top,16+safe.right,16+safe.bottom);insets}
        val code=intent.getStringExtra(EXERCISE)?:"squat"
        guidedTarget = intent.getIntExtra(GUIDED_REPS, 0)
        guidedArmed = savedInstanceState?.getBoolean("guidedArmed") == true
        coaching = code == COACH_AUTO_EXERCISE || guidedTarget > 0
        profile=runCatching { ExerciseProfiles.find(code) }.getOrDefault(ExerciseProfiles.find("squat"))
        binding.title.text=profile.name+" với camera · thử nghiệm"
        binding.guidance.text=profile.guidance+" Bấm bắt đầu rồi vào tư thế, chờ đếm ngược."
        binding.modelButton.isVisible=BuildConfig.DEBUG
        binding.coachChoice.setOnClickListener {
            nutriChoice("Bài tập cùng HLV", listOf("Tự nhận diện", "Squat", "Chống đẩy")) { index ->
                viewModel.selectCoachExercise(listOf(null, "squat", "push_up")[index])
            }
        }
        binding.startButton.setOnClickListener { viewModel.startOrResume() }
        binding.pauseButton.setOnClickListener { viewModel.pause() }
        binding.finishButton.setOnClickListener { viewModel.finish() }
        binding.switchCamera.setOnClickListener { if(viewModel.changeSetup(cameraFacing=if(viewModel.cameraFacing()=="BACK")"FRONT"else "BACK"))bindCamera(force=true) }
        binding.modelButton.setOnClickListener { if(viewModel.canChangeSetup())nutriChoice("Chọn mô hình camera", listOf("Pose Lite", "Pose Full")) { index ->
            if (viewModel.changeSetup(modelId = if (index == 0) MotionModels.lite.id else MotionModels.full.id)) bindCamera(force = true)
        } }
        binding.confirmButton.setOnClickListener {
            val result=viewModel.confirm(binding.confirmedReps.text.toString())?:return@setOnClickListener
            binding.confirmButton.isEnabled=false;lifecycleScope.launch {viewModel.waitForRelease();setResult(RESULT_OK,Intent().putExtra(RESULT,Json.encodeToString(result)));finish()}
        }
        onBackPressedDispatcher.addCallback(this,object: OnBackPressedCallback(true){override fun handleOnBackPressed(){
            viewModel.pause();NutriMateOverlay(this@MotionCaptureActivity, "Rời hiệp camera?").message("Giữ hiệp trên máy để mở lại từ đúng dòng hiệp, hoặc bỏ lần ghi này.").action("Ở lại").action("Giữ và quay lại") { setResult(RESULT_CANCELED);finish()}.action("Bỏ hiệp", primary = true) { viewModel.discard();lifecycleScope.launch {viewModel.waitForRelease();setResult(RESULT_DISCARDED,Intent().putExtra(CAPTURE,intent.getStringExtra(CAPTURE)));finish()}}.show()
        }})
        lifecycleScope.launch {repeatOnLifecycle(Lifecycle.State.STARTED){viewModel.uiState.collect { state->
            render(state)
            if (guidedTarget > 0 && !guidedArmed && state.modelReady && state.identityValid && state.display?.phase == CapturePhase.READY) {
                guidedArmed = true
                viewModel.startOrResume()
            }
            if(state.identityValid&&!state.loading&&boundModel==null&&state.display?.phase!=CapturePhase.REVIEW){if(ContextCompat.checkSelfPermission(this@MotionCaptureActivity,Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)bindCamera()else if(!permissionRequested){permissionRequested=true;permission.launch(Manifest.permission.CAMERA)}}
        }}}
        viewModel.initialize(code,intent.getStringExtra(CAPTURE).orEmpty(),intent.getStringExtra(OWNER).orEmpty(),intent.getStringExtra(DRAFT),if(intent.hasExtra(REVISION))intent.getIntExtra(REVISION,0)else null,guidedTarget>0)
    }
    private fun render(state: MotionCaptureUi){
        val value=state.display;val phase=value?.phase
        if (coaching) {
            state.coachExercise?.let { profile = ExerciseProfiles.find(it) }
            val mode = if (guidedTarget > 0) "Tập cùng HLV" else "Camera tự nhận diện"
            binding.title.text = if (state.coachExercise == null) mode else "$mode · ${profile.name}"
            binding.guidance.isVisible = phase != CapturePhase.RUNNING && phase != CapturePhase.REVIEW
            binding.guidance.text = if (state.coachExercise == null)
                "Đặt máy ngang bên hông, lấy toàn thân. Đứng thẳng để nhận squat hoặc vào tư thế trên của chống đẩy."
            else profile.guidance
            binding.coachChoice.isVisible = guidedTarget == 0 && state.identityValid && !state.loading && !state.arming &&
                (phase == null || phase == CapturePhase.READY)
            binding.coachChoice.text = if (state.coachExercise == null) "Chọn bài thủ công" else "Đổi bài nhận diện"
        }
        binding.counter.text=if(profile.measurement==CameraMeasurement.HOLD)"${(value?.qualifiedMs?:0)/1000} giây giữ · ${(value?.activeDurationMs?:0)/1000} giây hiệp"else "${value?.repetitions?:0} lần · ${(value?.activeDurationMs?:0)/1000} giây"
        if (guidedTarget > 0) binding.counter.text = "${value?.repetitions ?: 0}/$guidedTarget lần được giao"
        binding.status.text=if(state.loading)"Đang chuẩn bị phiên camera…"else if(state.arming)state.countdown?.let {"Tư thế đã sẵn sàng. Bắt đầu sau $it…"}?:state.observationHint?:"Đưa toàn thân vào khung và giữ tư thế trên để bắt đầu."else if(phase in listOf(CapturePhase.READY,CapturePhase.PAUSED))state.observationHint?:value?.message.orEmpty()else value?.message.orEmpty()
        if (coaching && state.identityValid && phase == null) binding.status.text = "Đang tìm tư thế bắt đầu…"
        binding.error.text=state.error?:if(state.recovered)"Đã khôi phục phần đã giữ. Thời gian đóng app không được cộng thêm."else ""
        binding.startButton.isEnabled=state.modelReady&&state.identityValid&&!state.loading&&!state.arming&&phase in listOf(CapturePhase.READY,CapturePhase.PAUSED)
        binding.startButton.setText(if(phase==CapturePhase.PAUSED)R.string.motion_resume else R.string.motion_start)
        binding.pauseButton.isEnabled=phase==CapturePhase.RUNNING||state.arming
        binding.pauseButton.text=if(state.arming)"Hủy chuẩn bị"else getString(R.string.motion_pause)
        binding.finishButton.isEnabled=phase in listOf(CapturePhase.RUNNING,CapturePhase.PAUSED)&&!state.loading&&!state.arming
        binding.setupControls.isVisible=(phase==CapturePhase.READY||coaching&&phase==null)&&!state.arming
        binding.runControls.isVisible=phase!=CapturePhase.REVIEW
        binding.previewContainer.isVisible=phase!=CapturePhase.REVIEW
        binding.reviewScroll.isVisible=phase==CapturePhase.REVIEW
        if(!isFinishing){
            if(state.arming&&!lastArming){audio.announce(profile.guidance+" Giữ tư thế bắt đầu và chờ đếm ngược.","Follow the camera placement guidance. Hold the starting position and wait for the countdown.");lastWarningAt=SystemClock.elapsedRealtime()}
            if(state.countdown!=null&&state.countdown!=lastCountdown)audio.announce(state.countdown.toString())
            if(phase==CapturePhase.RUNNING&&lastPhase!=CapturePhase.RUNNING)audio.announce("Bắt đầu","Start",true)
            if(phase==CapturePhase.PAUSED&&lastPhase==CapturePhase.RUNNING)audio.announce("Tạm dừng","Paused")
            val cue = value?.coachCue
            val counted = value != null && value.repetitions > lastSpokenCount
            if (phase == CapturePhase.RUNNING && coaching && cue != null && cue.atMs != lastCoachCueAt) {
                val count = if (counted) "${value.repetitions}. " else ""
                audio.announce(count + coachHint(cue.code, profile.code), count + coachHintEnglish(cue.code, profile.code))
                lastCoachCueAt = cue.atMs
                lastWarningAt = SystemClock.elapsedRealtime()
            } else if (phase == CapturePhase.RUNNING && counted && (!coaching || cue == null)) {
                audio.announce(value.repetitions.toString())
                lastWarningAt = SystemClock.elapsedRealtime()
            }
            if(phase==CapturePhase.RUNNING&&profile.measurement==CameraMeasurement.HOLD&&(value?.qualifiedMs?:0)/10000>lastHoldCue){lastHoldCue=(value?.qualifiedMs?:0)/10000;audio.announce("${lastHoldCue*10} giây","${lastHoldCue*10} seconds")}
            val warning=if(state.arming&&state.countdown==null)state.observationHint else if(phase==CapturePhase.RUNNING&&value?.message?.let {it.startsWith("Chưa")||it.startsWith("Đặt")||it.startsWith("Cơ thể")||it.startsWith("Có nhiều")||it.startsWith("Quan sát")}==true)value.message else null
            if(warning!=null&&SystemClock.elapsedRealtime()-lastWarningAt>7000){audio.announce(warning,"Camera cannot see the required pose. Place the camera beside your body and keep all joints in view.");lastWarningAt=SystemClock.elapsedRealtime()}
            if(phase==CapturePhase.REVIEW&&lastPhase!=CapturePhase.REVIEW)audio.announce("Kết thúc. Máy đếm ${value?.repetitions?:0} lần.","Finished. ${value?.repetitions?:0} repetitions.")
        }
        lastArming=state.arming;lastCountdown=state.countdown;lastSpokenCount=value?.repetitions?:0
        if(phase==CapturePhase.REVIEW&&lastPhase!=CapturePhase.REVIEW){
            cameraProvider?.unbindAll()
            val analysis=state.analysis
            binding.confirmButton.isEnabled=analysis!=null&&state.identityValid
            if(analysis==null)binding.reviewText.text="Chưa có đủ khung hình quan sát hợp lệ để xác nhận hiệp camera. Quay lại để ghi lại hoặc nhập tay."
            else{
                binding.confirmedReps.setText(if(analysis.hold!=null)(analysis.hold.qualifiedMs/1000).toString()else analysis.machineReps.toString())
                (binding.confirmedReps.parent.parent as? com.google.android.material.textfield.TextInputLayout)?.hint=if(analysis.hold!=null)"Số giây bạn xác nhận"else getString(R.string.motion_confirmed_reps)
                binding.reviewText.text=(if(analysis.hold!=null)"Máy ghi thời gian giữ: ${analysis.hold.qualifiedMs/1000} giây\nCần điều chỉnh: ${analysis.hold.needsAdjustmentMs/1000} giây\nChưa quan sát đủ: ${analysis.hold.unobservedMs/1000} giây\nThời gian hiệp: ${analysis.activeDurationMs/1000} giây\nTiêu chí thử nghiệm, chưa đánh giá toàn bộ kỹ thuật.\n\n"else "Máy đếm: ${analysis.machineReps} lần\nĐáp ứng tiêu chí đã kiểm: ${analysis.meetsCriteriaReps}\nCần điều chỉnh: ${analysis.needsAdjustmentReps}\nChưa đủ dữ liệu đánh giá: ${analysis.unassessedReps}\nQuan sát được ${analysis.observedFrames}/${analysis.totalFrames} khung hình; ${analysis.observationGaps} lần gián đoạn.\nCác tiêu chí chỉ là biên độ/góc quan sát và độ ổn định của chu kỳ.\n\n"+analysis.repetitions.takeLast(30).joinToString("\n"){r->"Lần ${r.index}: ${assessmentLabel(r.status)}"+if(r.feedbackCodes.isEmpty())""else " — "+r.feedbackCodes.joinToString { feedbackLabel(it) }})
            }
        }
        lastPhase=phase
        if (guidedTarget > 0 && !reachedGuidedTarget && phase == CapturePhase.RUNNING &&
            (value?.repetitions ?: 0) >= guidedTarget) {
            reachedGuidedTarget = true
            viewModel.finish()
        }
    }
    private fun bindCamera(force: Boolean=false){
        if(isFinishing||ContextCompat.checkSelfPermission(this,Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)return
        val selected=viewModel.selectedModel();val key=selected.id+viewModel.cameraFacing();if(!force&&boundModel==key)return;boundModel=key
        executor.execute {
            try { processor?.close();processor=PoseProcessor(applicationContext,selected);runOnUiThread { if(!isDestroyed){viewModel.modelReady();setupCamera()} } }
            catch(e: Exception){runOnUiThread { viewModel.cameraError(e.message?:"Không tải được mô hình nhận diện.") }}
        }
    }
    private fun setupCamera(){
        val future=ProcessCameraProvider.getInstance(this)
        future.addListener({
            if(isDestroyed||isFinishing)return@addListener
            try{
                val provider=future.get();cameraProvider=provider;provider.unbindAll()
                val selector=if(viewModel.cameraFacing()=="FRONT")CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                if(!provider.hasCamera(selector))throw IllegalStateException("Camera đã chọn không có trên máy. Chọn camera còn lại.")
                binding.overlay.mirrored=viewModel.cameraFacing()=="FRONT"
                val preview=Preview.Builder().build().also { it.setSurfaceProvider(binding.preview.surfaceProvider) }
                val analysis=ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888).build()
                analysis.setAnalyzer(executor){image->
                    var bitmap: Bitmap?=null;var rotated: Bitmap?=null
                    try{
                        bitmap=image.toBitmap()
                        rotated=if(image.imageInfo.rotationDegrees==0)bitmap else Bitmap.createBitmap(bitmap,0,0,bitmap.width,bitmap.height,Matrix().apply { postRotate(image.imageInfo.rotationDegrees.toFloat()) },true)
                        val observation=processor?.detect(rotated,SystemClock.elapsedRealtime())?:return@setAnalyzer
                        processedFrames.incrementAndGet();binding.overlay.update(observation);viewModel.onPose(observation)
                    }catch(e: Exception){runOnUiThread { viewModel.cameraError(e.message?:"Không đọc được khung hình camera.") }}
                    finally{if(rotated!==bitmap)rotated?.recycle();bitmap?.recycle();image.close()}
                }
                provider.bindToLifecycle(this,selector,preview,analysis)
            }catch(e: Exception){viewModel.cameraError(e.message?:"Chưa mở được camera.")}
        },ContextCompat.getMainExecutor(this))
    }
    override fun onStop(){viewModel.onBackground();if(::audio.isInitialized)audio.stop();super.onStop()}
    override fun onDestroy(){if(::audio.isInitialized)audio.close();cameraProvider?.unbindAll();executor.execute { processor?.close();processor=null };executor.shutdown();super.onDestroy()}
    companion object {
        const val GUIDED_REPS = "guidedTargetReps"
        const val EXERCISE="exerciseCode";const val CAPTURE="captureId";const val OWNER="ownerScope";const val DRAFT="draftId";const val REVISION="draftRevision";const val RESULT="motionResult";const val RESULT_DISCARDED=2
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("guidedArmed", guidedArmed)
        super.onSaveInstanceState(outState)
    }
}
