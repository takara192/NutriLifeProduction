package com.winnix.base.ui.motion

import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.text.InputType
import android.widget.*
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import com.winnix.base.R
import com.winnix.base.ui.components.NutriMateOverlay
import com.winnix.base.ui.components.nutriAction
import com.winnix.base.data.motion.*
import com.winnix.base.data.workout.*
import com.winnix.base.domain.motion.*
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.*
import kotlinx.serialization.json.Json
import javax.inject.Inject

@AndroidEntryPoint class ActivityTimerActivity: AppCompatActivity(){
    @Inject lateinit var repository: WorkoutRepository
    @Inject lateinit var sessions: WorkoutSessionManager
    @Inject lateinit var snapshots: ActivityTimerStore
    @Inject lateinit var controllers: MotionCaptureStore
    private var engine: ActivityTimerEngine?=null
    private var identity: WorkoutSession?=null
    private var owner="";private var id="";private var code=""
    private var guidedSeconds = 0
    private var lease: MotionLease?=null;private var heartbeat: Job?=null;private var releaseJob: Job?=null;private var acquiring: Job?=null
    private lateinit var counter: TextView;private lateinit var status: TextView;private lateinit var start: TextView;private lateinit var pauseButton: TextView;private lateinit var finishButton: TextView;private lateinit var confirm: TextView;private lateinit var seconds: EditText
    override fun onCreate(savedInstanceState: Bundle?){
        super.onCreate(savedInstanceState)
        val spacing = (20 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(spacing, spacing, spacing, spacing)
        }
        setContentView(ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(getColor(R.color.nutrimate_page))
            addView(root)
        })
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(spacing, spacing + safe.top, spacing, spacing + safe.bottom)
            insets
        }
        fun label(text: String) = TextView(this).apply {
            this.text = text
            textSize = 18f
            setTextColor(0xFF192B22.toInt())
            root.addView(this, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = spacing / 2 })
        }
        code=intent.getStringExtra(MotionCaptureActivity.EXERCISE).orEmpty();id=intent.getStringExtra(MotionCaptureActivity.CAPTURE).orEmpty();owner=intent.getStringExtra(MotionCaptureActivity.OWNER).orEmpty()
        guidedSeconds = intent.getIntExtra(GUIDED_SECONDS, 0)
        label(mapOf("walking" to "Đi bộ","running" to "Chạy bộ","cycling" to "Đạp xe")[code]?:"Đồng hồ hoạt động")
        label("Thời gian bạn chủ động ghi, loại phần tạm dừng. Đồng hồ không tự nhận biết bạn đang vận động; chưa đo GPS/quãng đường.")
        if (guidedSeconds > 0) label("Mục tiêu bước này · $guidedSeconds giây")
        counter=label("0 giây");counter.textSize=32f;status=label("Đang kiểm tra tài khoản…")
        fun button(text: String, primary: Boolean = false, action: () -> Unit) = nutriAction(text, primary).apply {
            setOnClickListener { action() }
            root.addView(this, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = spacing / 2 })
        }
        start=button("Bắt đầu / Tiếp tục", primary = true){startTimer()};pauseButton=button("Tạm dừng"){pause()};finishButton=button("Kết thúc"){finishTimer()}
        seconds=EditText(this).apply {hint="Số giây bạn xác nhận";inputType=InputType.TYPE_CLASS_NUMBER;setTextColor(0xFF192B22.toInt());setHintTextColor(0xFF52695C.toInt());root.addView(this)}
        confirm=button("Xác nhận hoạt động", primary = true){
            val evidence=engine?.evidence()?:return@button;val value=seconds.text.toString().toLongOrNull()
            if(value==null||value<1||value>9_007_199_254_740_991L){status.text="Nhập số giây xác nhận là số nguyên dương.";return@button}
            if(sessions.session.value!=identity){status.text="Phiên tài khoản đã thay đổi.";return@button}
            release();confirm.isEnabled=false;lifecycleScope.launch {releaseJob?.join();setResult(RESULT_OK,Intent().putExtra(MotionCaptureActivity.RESULT,Json.encodeToString(ActivityTimerResult(evidence,value))));finish()}
        }
        onBackPressedDispatcher.addCallback(this,object: OnBackPressedCallback(true){override fun handleOnBackPressed(){pause();NutriMateOverlay(this@ActivityTimerActivity, "Rời đồng hồ?").message("Giữ phần đã ghi trên máy hoặc bỏ lần ghi này.").action("Ở lại").action("Giữ và quay lại") { finish()}.action("Bỏ lần ghi", primary = true) { snapshots.clear(owner,id);setResult(MotionCaptureActivity.RESULT_DISCARDED,Intent().putExtra(MotionCaptureActivity.CAPTURE,id));finish()}.show()}})
        render();lifecycleScope.launch {try{
            require(code in listOf("walking","running","cycling"));val session=sessions.session.value?:error("Cần mở phiên đăng nhập.")
            check(repository.context(session).storageScope==owner){"Phạm vi tài khoản đã thay đổi."};identity=session
            val snapshot = snapshots.read(owner,id)
            engine=ActivityTimerEngine(snapshot?:ActivityTimerSnapshot(id,code));status.text="Sẵn sàng. Phần đóng nền không được cộng thêm.";render()
            if (guidedSeconds > 0 && snapshot == null) startTimer()
        }catch(e: Exception){status.text=e.message}}
        lifecycleScope.launch {while(isActive){delay(500);engine?.let {
            val snapshot = it.snapshot(now())
            counter.text = "${snapshot.elapsedMs/1000} giây"
            if (guidedSeconds > 0 && snapshot.phase == CapturePhase.RUNNING && snapshot.elapsedMs >= guidedSeconds * 1000L) finishTimer()
            else save()
        }}}
        lifecycleScope.launch {sessions.session.collect {if(identity!=null&&it!=identity){pause();identity=null;status.text="Tài khoản đã thay đổi. Quay lại nhật ký.";render()}}}
    }
    private fun finishTimer() { engine?.finish(now()); save(); release(); render() }
    private fun startTimer(){
        if(acquiring?.isActive==true||engine==null)return
        val session=identity?:return;if(sessions.session.value!=session)return
        start.isEnabled=false;acquiring=lifecycleScope.launch {try{
            lease=repository.acquireMotion(session,MotionLeaseRequest(id,controllers.controllerId,intent.getStringExtra(MotionCaptureActivity.DRAFT),if(intent.hasExtra(MotionCaptureActivity.REVISION))intent.getIntExtra(MotionCaptureActivity.REVISION,0)else null))
            check(sessions.session.value==session){"Phiên tài khoản đã đổi."};engine?.start(now());status.text="Đang ghi thời gian hoạt động.";save();render();heartbeat?.cancel()
            heartbeat=lifecycleScope.launch {while(isActive){delay(20000);try{lease=repository.renewMotion(session,lease?:break)}catch(e: Exception){if(e is CancellationException)throw e;pause();status.text="Không giữ được quyền điều khiển. Kết nối lại để tiếp tục.";break}}}
        }catch(e: Exception){if(e is CancellationException)throw e;status.text=e.message;release()}finally{render()}}
    }
    private fun pause(){acquiring?.cancel();engine?.pause(now());save();release();if(::start.isInitialized)render()}
    private fun release(){heartbeat?.cancel();val old=lease;lease=null;val session=identity;if(old!=null&&session!=null)releaseJob=lifecycleScope.launch {runCatching {repository.releaseMotion(session,old)}}}
    private fun save(){val snapshot=engine?.snapshot(now())?:return;if(!snapshots.write(owner,snapshot))status.text="Chưa giữ được đồng hồ trên máy; hãy xác nhận trước khi đóng app."}
    private fun render(){if(!::start.isInitialized)return;val snapshot=engine?.snapshot(now());val phase=snapshot?.phase;counter.text="${(snapshot?.elapsedMs?:0)/1000} giây";start.isEnabled=identity!=null&&phase in listOf(CapturePhase.READY,CapturePhase.PAUSED);pauseButton.isEnabled=phase==CapturePhase.RUNNING;finishButton.isEnabled=phase in listOf(CapturePhase.RUNNING,CapturePhase.PAUSED);seconds.visibility=if(phase==CapturePhase.REVIEW)android.view.View.VISIBLE else android.view.View.GONE;confirm.visibility=seconds.visibility;confirm.isEnabled=engine?.evidence()!=null&&identity!=null;if(phase==CapturePhase.REVIEW&&seconds.text.isEmpty())seconds.setText((((snapshot?.elapsedMs?:0)+999)/1000).toString())}
    private fun now()=SystemClock.elapsedRealtime()
    override fun onStop(){pause();super.onStop()}
    companion object { const val GUIDED_SECONDS = "guidedTargetSeconds" }
}
