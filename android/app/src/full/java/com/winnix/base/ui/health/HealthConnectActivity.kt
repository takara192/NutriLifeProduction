package com.winnix.base.ui.health

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import com.winnix.base.ui.components.NutriMateOverlay
import com.winnix.base.ui.components.nutriDate
import com.winnix.base.data.health.*
import com.winnix.base.data.workout.*
import com.winnix.base.domain.workout.workoutZone
import com.winnix.base.ui.product.WorkoutUi
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.*
import java.time.LocalDate
import javax.inject.Inject

@AndroidEntryPoint class HealthConnectActivity: AppCompatActivity(){
    @Inject lateinit var repository: WorkoutRepository
    @Inject lateinit var sessions: WorkoutSessionManager
    private lateinit var reader: HealthWorkoutReader
    private lateinit var page: LinearLayout
    private lateinit var body: LinearLayout
    private var local: HealthLocalState?=null
    private var identity: WorkoutSession?=null
    private var job: Job?=null
    private var message="Đang kiểm tra khả dụng…"
    private var granted=false;private var accepting=true;private var sourceUse=false
    private var policies=emptyList<HealthSourcePolicy>();private var preview=emptyList<HealthSourceRecord>();private var imported=emptyList<HealthImport>();private var connections=emptyList<HealthConnection>()
    private val selected=mutableSetOf<String>()
    private var from=LocalDate.now(workoutZone).minusDays(6);private var to=LocalDate.now(workoutZone)
    private val permission=registerForActivityResult(PermissionController.createRequestPermissionResultContract()){perform {updatePermission();load();message=if(granted)"Đã có quyền đọc buổi. Chọn ngày và xem trước."else "Chưa có quyền đọc. Nhật ký nội bộ vẫn dùng bình thường."}}
    override fun onCreate(savedInstanceState: Bundle?){super.onCreate(savedInstanceState);reader=HealthWorkoutReader(this);page=WorkoutUi.scrollPage(this);render()
        perform {val session=sessions.session.value?:error("Mở phiên đăng nhập trong nhật ký trước.");identity=session;local=HealthLocalState(this@HealthConnectActivity,repository.context(session).storageScope);updatePermission();load();message=availabilityText()}
        lifecycleScope.launch {sessions.session.collect {if(identity!=null&&it!=identity){job?.cancel();identity=null;preview=emptyList();imported=emptyList();selected.clear();message="Tài khoản đã thay đổi. Quay lại nhật ký.";render()}}}
    }
    override fun onResume(){super.onResume();if(local!=null&&job?.isActive!=true)perform {updatePermission();load();message=availabilityText()}}
    private fun perform(block: suspend ()->Unit){if(job?.isActive==true)return;job=lifecycleScope.launch {try{block()}catch(e: CancellationException){throw e}catch(e: SecurityException){granted=false;preview=emptyList();selected.clear();message="Không đọc được dữ liệu trong quyền/phạm vi lịch sử đã cấp. Không kết luận nguồn bị xóa.";runCatching {updatePermission()}}catch(e: Exception){message=e.message?:"Chưa thực hiện được, có thể thử lại."}finally{if(!isDestroyed)render()}}}
    private fun session(): WorkoutSession {val value=identity?:error("Chưa có phiên tài khoản.");check(sessions.session.value==value){"Phiên đã thay đổi."};return value}
    private fun state()=local?:error("Chưa xác định kho thiết bị.")
    private fun availabilityText()=when(reader.status()){HealthConnectClient.SDK_AVAILABLE->if(granted)"Health Connect đã sẵn sàng. Đọc chủ động, chỉ buổi tập; không đọc quãng đường."else "Health Connect có trên máy; chưa có quyền đọc buổi.";HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED->"Cần cài/cập nhật Health Connect. Android 9–13 dùng ứng dụng từ Google Play.";else->"Health Connect không khả dụng trên cấu hình này. Có thể dùng nhật ký và đồng hồ nội bộ."}
    private suspend fun updatePermission(){val permissionStatus=if(reader.status()!=HealthConnectClient.SDK_AVAILABLE)"UNAVAILABLE"else if(reader.granted())"GRANTED"else "REVOKED";granted=permissionStatus=="GRANTED";val result=repository.healthConnection(session(),HealthConnectionRequest(state().value.scopeId,permissionStatus));accepting=result.accepting;if(!granted){preview=emptyList();selected.clear()}}
    private suspend fun load(){policies=repository.healthSources(session());connections=repository.healthConnections(session());val records=mutableListOf<HealthImport>();var cursor: String?=null;do{val page=repository.healthImports(session(),after=cursor);records+=page.items;cursor=page.nextCursor}while(cursor!=null);imported=records.sortedByDescending {it.startedAt}}
    private fun label(text: String,size: Float=16f){body.addView(WorkoutUi.text(this,text,size),WorkoutUi.item(this))}
    private fun button(text: String,enabled: Boolean=true,action: ()->Unit){body.addView(WorkoutUi.button(this,text,WorkoutUi.Action.SECONDARY,action).apply { isEnabled=enabled },WorkoutUi.item(this))}
    private fun date(first: Boolean) {
        nutriDate(if (first) from else to) { date ->
            if (first) from = date else to = date
            preview = emptyList()
            selected.clear()
            render()
        }
    }
    private fun render(){
        if(!::page.isInitialized)return
        page.removeAllViews()
        page.addView(WorkoutUi.button(this,"Quay lại",WorkoutUi.Action.TAB){finish()},WorkoutUi.item(this))
        WorkoutUi.heading(page,"Kết nối Health Connect",28f)
        body=WorkoutUi.card(page,WorkoutUi.selected)
        label(message)
        button("Quyền riêng tư và cách dùng dữ liệu"){startActivity(Intent(this,HealthPrivacyActivity::class.java))}
        if(reader.status()==HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)button("Mở Health Connect trên Google Play"){runCatching {startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata")))}}
        button("Cấp / kiểm tra quyền đọc buổi",identity!=null&&reader.status()==HealthConnectClient.SDK_AVAILABLE){permission.launch(reader.permissions)}
        button("Mở quản lý quyền Health Connect",reader.status()==HealthConnectClient.SDK_AVAILABLE){runCatching {startActivity(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))}.onFailure {message="Mở Health Connect từ Cài đặt để quản lý quyền.";render()}}
        body=WorkoutUi.card(page)
        WorkoutUi.heading(body,"Xem trước buổi tập")
        button("Từ ngày $from"){date(true)};button("Đến ngày $to"){date(false)}
        button("Xem trước buổi trong khoảng ngày",granted&&identity!=null){perform {
            require(!from.isAfter(to)&&java.time.temporal.ChronoUnit.DAYS.between(from,to)<=30){"Chọn khoảng tối đa 31 ngày và ngày đầu không sau ngày cuối."}
            updatePermission();check(granted){"Chưa có quyền đọc buổi."}
            preview=reader.preview(from.atStartOfDay(workoutZone).toInstant(),to.plusDays(1).atStartOfDay(workoutZone).toInstant(),state());selected.clear();message=if(preview.isEmpty())"Không có buổi nguồn trong khoảng đã đọc; điều này không có nghĩa bạn không tập."else "Đã đọc ${preview.size} buổi. Chỉ chọn nguồn đủ điều kiện lưu; chưa nhập lên hệ thống."
        }}
        preview.forEach {record->val allowed=policies.any {it.origin==record.origin&&it.storageAllowed};val key=record.origin+":"+record.recordId
            body.addView(CheckBox(this).apply {text="${record.name}\n${record.origin}\n${record.startedAt} → ${record.endedAt}\n"+if(allowed)"Có thể chọn nhập; hệ thống kiểm tra nghi trùng khi lưu."else "Nguồn chưa đủ điều kiện lưu; chỉ xem trước trên máy.";isEnabled=allowed;isChecked=key in selected;setOnCheckedChangeListener {_,checked->if(checked)selected.add(key)else selected.remove(key)}})
        }
        body.addView(CheckBox(this).apply {text="Tôi được phép lưu bản sao các buổi đã chọn vào NutriMate để xem và báo cáo.";isChecked=sourceUse;setOnCheckedChangeListener {_,checked->sourceUse=checked}})
        button("Nhập những buổi đã chọn",granted&&accepting&&identity!=null){perform {
            check(sourceUse){"Cần xác nhận quyền lưu bản sao."};val chosen=preview.filter {it.origin+":"+it.recordId in selected};require(chosen.isNotEmpty()){"Chọn ít nhất một buổi đủ điều kiện."};updatePermission();check(granted){"Quyền đã thay đổi."}
            for(batch in chosen.chunked(200))repository.importHealth(session(),HealthImportRequest(state().value.scopeId,true,batch));load();message="Đã nhập/cập nhật ${chosen.size} buổi đã chọn. Bản nghi trùng chưa cộng thêm vào tổng chính."
        }}
        body=WorkoutUi.card(page)
        WorkoutUi.heading(body,"Đồng bộ và bản đã nhập")
        button("Tải thay đổi / xóa từ nguồn",granted&&accepting&&identity!=null){perform {updatePermission();reader.refresh(session(),repository,state(),policies.filter {it.storageAllowed}.map {it.origin}.toSet());load();message="Đã kiểm tra thay đổi từ nguồn. Bản chưa xác minh được giữ riêng; không suy ra xóa từ việc thiếu trong một trang đọc."}}
        if(granted&&!accepting)button("Tiếp tục nhận bản sao trên thiết bị này"){perform {repository.healthConnection(session(),HealthConnectionRequest(state().value.scopeId,"GRANTED",resumeReceiving=true));updatePermission();load();message="Đã bật lại việc nhận bản sao theo lựa chọn của bạn."}}
        button("Làm mới bản đã nhập trên hệ thống",identity!=null){perform {load();message="Đã tải bản sao hiện có. Web/Android xem cùng tài khoản."}}
        connections.forEach {c->label("Kho ${c.scopeId.take(8)} · quyền ${c.permissionStatus} · kiểm tra ${c.checkedAt}");if(c.accepting==1)button("Dừng nhận từ kho ${c.scopeId.take(8)}"){perform {repository.healthConnection(session(),HealthConnectionRequest(c.scopeId,c.permissionStatus,stopReceiving=true));if(c.scopeId==local?.value?.scopeId)accepting=false;load();message="Đã dừng nhận bản sao. Thu hồi quyền hệ điều hành cần thực hiện trong Health Connect."}}}
        label("Bản đã nhập",21f)
        imported.filter {r->val date=intent.getStringExtra("reportDate");date==null||java.time.Instant.parse(r.startedAt).atZone(workoutZone).toLocalDate().toString()==date}.forEach {r->label(if(r.status in listOf("COPY_DELETED","SOURCE_DELETED"))"Bản đã xóa · ${r.origin} · ${healthStatusLabel(r.status)}"else "${r.name.ifBlank {"Bản đã xóa"}}\n${r.origin}\n${r.startedAt} · khoảng nguồn ${r.recordedDurationSeconds} giây\nTrạng thái ${healthStatusLabel(r.status)} · ${if(r.reportEligible)"được tính báo cáo"else "chưa tính báo cáo"}\nLần cập nhật ${r.updatedAt}; quyền ${r.permissionStatus}")
            if(r.status !in listOf("COPY_DELETED","SOURCE_DELETED")){
                if(r.status in listOf("POSSIBLE_DUPLICATE","EXCLUDED"))button("Xác nhận tính riêng bản này"){NutriMateOverlay(this, "Tính riêng buổi nguồn?").message("Chỉ chọn nếu đây là buổi khác với các bản đang có, để tránh cộng trùng.").action("Giữ nghi trùng").action("Tính riêng", primary = true) { perform {repository.decideHealth(session(),r,"KEEP_SEPARATE");load();message="Đã ghi quyết định tính riêng."}}.show()}
                button("Loại bản này khỏi báo cáo"){perform {repository.decideHealth(session(),r,"EXCLUDE");load()}}
                button("Xóa bản sao ${r.name}"){NutriMateOverlay(this, "Xóa bản sao?").message("Không xóa dữ liệu nguồn/Health Connect. Bản sao này không được tự nhập lại bởi lần gửi cũ.").action("Giữ").action("Xóa bản sao", primary = true) { perform {repository.deleteHealth(session(),r);load();message="Đã xóa bản sao và loại khỏi báo cáo."}}.show()}
            }
        }
    }
    override fun onStop(){job?.cancel();super.onStop()}
}

fun healthStatusLabel(status: String)=mapOf("ELIGIBLE" to "đủ điều kiện","POSSIBLE_DUPLICATE" to "nghi trùng","EXCLUDED" to "đã loại","STALE" to "cần xác minh lại nguồn","SOURCE_DELETED" to "nguồn đã xóa","COPY_DELETED" to "đã xóa bản sao")[status]?:status
