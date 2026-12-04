package com.winnix.base.ui.workout

import android.graphics.Typeface
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.core.widget.doAfterTextChanged
import androidx.fragment.app.viewModels
import com.google.android.material.card.MaterialCardView
import com.google.android.material.checkbox.MaterialCheckBox
import com.winnix.base.ui.components.NutriMateOverlay
import com.winnix.base.ui.components.nutriAction
import com.winnix.base.ui.components.nutriChoice
import com.winnix.base.ui.components.nutriDate
import com.winnix.base.ui.components.nutriTime
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import com.winnix.base.BuildConfig
import com.winnix.base.databinding.FragmentWorkoutBinding
import com.winnix.base.domain.workout.*
import com.winnix.base.ui.core.MainActivity
import com.winnix.base.ui.core.WindowInsetStrategy
import com.winnix.base.ui.core.base.BaseFragment
import com.winnix.base.ui.utils.repeatOnView
import dagger.hilt.android.AndroidEntryPoint
import java.time.LocalDate
import java.time.LocalTime
import android.content.Intent
import androidx.activity.result.contract.ActivityResultContracts
import com.winnix.base.ui.motion.MotionCaptureActivity
import com.winnix.base.ui.motion.ActivityTimerActivity
import com.winnix.base.domain.motion.*
import kotlinx.serialization.json.Json

@AndroidEntryPoint
class WorkoutFragment : BaseFragment<FragmentWorkoutBinding>(FragmentWorkoutBinding::inflate) {
    private val viewModel: WorkoutViewModel by viewModels()
    private var current = WorkoutUiState()
    private val cameraLauncher=registerForActivityResult(ActivityResultContracts.StartActivityForResult()){result->
        if(result.resultCode==android.app.Activity.RESULT_OK){try{val data=Json.decodeFromString<MotionCaptureResult>(result.data?.getStringExtra(MotionCaptureActivity.RESULT).orEmpty());viewModel.applyCamera(data)}catch(_: Exception){viewModel.cameraCancelled()}}
        else viewModel.cameraCancelled(if(result.resultCode==MotionCaptureActivity.RESULT_DISCARDED)result.data?.getStringExtra(MotionCaptureActivity.CAPTURE)else null)
    }
    private val timerLauncher=registerForActivityResult(ActivityResultContracts.StartActivityForResult()){result->
        if(result.resultCode==android.app.Activity.RESULT_OK){runCatching {viewModel.applyTimer(Json.decodeFromString<ActivityTimerResult>(result.data?.getStringExtra(MotionCaptureActivity.RESULT).orEmpty()))}.onFailure {viewModel.cameraCancelled()}}
        else viewModel.cameraCancelled(if(result.resultCode==MotionCaptureActivity.RESULT_DISCARDED)result.data?.getStringExtra(MotionCaptureActivity.CAPTURE)else null)
    }
    private val ctx get() = requireContext()
    private fun launchCoach() {
        val target = viewModel.prepareCoach() ?: return
        val intent = Intent(ctx, MotionCaptureActivity::class.java)
            .putExtra(MotionCaptureActivity.EXERCISE, target.exercise)
            .putExtra(MotionCaptureActivity.CAPTURE, target.captureId)
            .putExtra(MotionCaptureActivity.OWNER, target.ownerScope)
        target.draftId?.let {
            intent.putExtra(MotionCaptureActivity.DRAFT, it)
            target.revision?.let { revision -> intent.putExtra(MotionCaptureActivity.REVISION, revision) }
        }
        cameraLauncher.launch(intent)
    }
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    override val insetStrategy: WindowInsetStrategy by lazy {
        WindowInsetStrategy.ManualHandle(listenToKeyboard = true) { top, bottom -> binding.workoutRoot.updatePadding(top = top, bottom = bottom) }
    }

    override fun setupView() {
        requireActivity().onBackPressedDispatcher.addCallback(viewLifecycleOwner, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when (current.screen) {
                    WorkoutScreen.PICKER, WorkoutScreen.REVIEW -> if (!viewModel.locked) viewModel.editor() else if(!current.loading)leaveDraft { viewModel.history() }
                    WorkoutScreen.EDITOR -> leaveDraft { viewModel.history() }
                    WorkoutScreen.DETAIL, WorkoutScreen.DRAFTS, WorkoutScreen.REPORT -> viewModel.history()
                    WorkoutScreen.HISTORY -> { isEnabled = false; requireActivity().onBackPressedDispatcher.onBackPressed(); isEnabled = true }
                }
            }
        })
    }
    override fun setUpListener() { binding.backButton.setOnClickListener { leaveDraft { viewModel.history() } } }
    override fun setupObserver() { repeatOnView { viewModel.uiState.collect(::render) } }

    private fun leaveDraft(action: () -> Unit) {
        if (current.loading) return
        if (viewModel.draft == null) action() else NutriMateOverlay(requireActivity(), "Buổi tập chưa lưu")
            .message(if (viewModel.awaitingConfirmation) "Lần gửi chưa rõ kết quả. Thao tác được giữ trên máy; nên thử lại để xác minh." else "Nội dung được giữ trên máy để khôi phục. Phần chưa gửi chưa có ở thiết bị khác.")
            .action("Tiếp tục nhập").action("Giữ trên máy và rời", primary = true) { action() }.show()
    }
    private fun column(parent: LinearLayout): LinearLayout = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(14) }
        parent.addView(this)
    }
    private fun title(parent: LinearLayout, value: String, size: Float = 24f): TextView = TextView(ctx).apply {
        text = value; textSize = size; setTypeface(typeface, Typeface.BOLD)
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(12) }
        androidx.core.view.ViewCompat.setAccessibilityHeading(this, true); parent.addView(this)
    }
    private fun text(parent: LinearLayout, value: String): TextView = TextView(ctx).apply {
        text = value; textSize = 14f
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(12) }
        parent.addView(this)
    }
    private fun button(parent: LinearLayout, label: String, enabled: Boolean = true, onClick: () -> Unit) = ctx.nutriAction(label).apply {
        isEnabled = enabled
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) }
        setOnClickListener { onClick() }; parent.addView(this)
    }
    private fun card(parent: LinearLayout, content: (LinearLayout) -> Unit) {
        val surface = MaterialCardView(ctx).apply {
            radius = dp(16).toFloat(); cardElevation = 0f
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(16) }
        }
        val body = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16),dp(16),dp(16),dp(12)) }
        surface.addView(body);parent.addView(surface);content(body)
    }
    private fun input(parent: LinearLayout, label: String, value: String, path: String = "", type: Int = InputType.TYPE_CLASS_TEXT,
        enabled: Boolean = !viewModel.locked, max: Int? = null, onChange: (String) -> Unit): TextInputEditText {
        val layout = TextInputLayout(ctx).apply {
            hint = label
            layoutParams = LinearLayout.LayoutParams(-1,-2).apply { bottomMargin = dp(14) }
            boxBackgroundMode = TextInputLayout.BOX_BACKGROUND_OUTLINE
            error = current.fields[path]
        }
        val edit = TextInputEditText(ctx).apply {
            tag = path
            inputType = type; setText(value); isEnabled = enabled; textSize = 16f
            if (max != null) filters = arrayOf(android.text.InputFilter.LengthFilter(max))
            doAfterTextChanged { onChange(it?.toString().orEmpty()); if (layout.error != null) layout.error = null }
        }
        layout.addView(edit);parent.addView(layout);return edit
    }
    private fun render(state: WorkoutUiState) {
        val previous = current
        current = state
        binding.content.removeAllViews()
        binding.backButton.isVisible = state.hasSession && state.screen != WorkoutScreen.HISTORY
        binding.backButton.isEnabled = !state.loading
        val parent = binding.content
        if (BuildConfig.DEBUG && !requireActivity().intent.getBooleanExtra(com.winnix.base.ui.core.MainActivity.OPEN_WORKOUT, false)) {
            button(parent, "Phiên phát triển", !state.loading) { leaveDraft { sessionDialog() } }
        }
        if (!state.hasSession) {
            title(parent,"Nhật ký vận động")
            text(parent,if (BuildConfig.DEBUG) "Mở Phiên phát triển để nhập địa chỉ API và mã thử nghiệm." else "Đăng nhập từ hệ thống chung để mở nhật ký.")
            return
        }
        val navigation=LinearLayout(ctx).apply { orientation=LinearLayout.HORIZONTAL }
        parent.addView(navigation)
        fun nav(label: String,action: ()->Unit){button(navigation,label,!state.loading){leaveDraft(action)}.layoutParams=LinearLayout.LayoutParams(0,-2,1f)}
        nav("Nhật ký"){viewModel.history()};nav("Bản nháp"){viewModel.showDrafts()};nav("Tiến độ"){viewModel.showReport()}
        button(parent,"Health Connect · buổi đã nhập",!state.loading){startActivity(Intent(ctx,com.winnix.base.ui.health.HealthConnectActivity::class.java))}
        if(state.hasRecovery&&viewModel.draft==null){
            card(parent){body->title(body,"Có nội dung đang dở trên máy",18f);text(body,"Được giữ riêng theo tài khoản này.")
                button(body,"Khôi phục nội dung",!state.loading){viewModel.restoreRecovery()}
                button(body,"Bỏ nội dung trên máy",!state.loading){NutriMateOverlay(requireActivity(), "Bỏ nội dung trên máy?").message("Nếu đã gửi mà chưa rõ kết quả, hãy xác minh trước.").action("Giữ lại").action("Bỏ nội dung", primary = true) { viewModel.discardRecovery()}.show()}
            }
        }
        if(state.localIssue)text(parent,"Chưa giữ được nội dung trên máy. Hãy lưu nháp lên hệ thống trước khi đóng app.")
        if(state.errorCode=="REVISION_CONFLICT")button(parent,"Xem bản mới trên hệ thống",!state.loading){NutriMateOverlay(requireActivity(), "Xem bản mới?").message("Thay nội dung đang sửa bằng bản hệ thống mới nhất.").action("Giữ nội dung").action("Đọc bản mới", primary = true) { viewModel.reloadConflict()}.show()}
        if(viewModel.awaitingConfirmation&&viewModel.review==null)button(parent,"Thử lại thao tác đang chờ",!state.loading){viewModel.retryPending()}
        state.error?.let {
            text(parent, it + if (state.fields.isEmpty()) "" else "\n" + state.fields.entries.joinToString("\n") { f -> "${f.key}: ${f.value}" }).apply {
                accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
                setTextColor(com.google.android.material.color.MaterialColors.getColor(this,androidx.appcompat.R.attr.colorError))
            }
        }
        state.notice?.let { text(parent,it).accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        if (state.loading) text(parent,"Đang tải / xác nhận…").accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        when (state.screen) {
            WorkoutScreen.HISTORY -> history(parent)
            WorkoutScreen.EDITOR -> editor(parent)
            WorkoutScreen.PICKER -> picker(parent)
            WorkoutScreen.REVIEW -> review(parent)
            WorkoutScreen.DRAFTS -> drafts(parent)
            WorkoutScreen.REPORT -> report(parent)
            WorkoutScreen.DETAIL -> {
                title(parent,"Chi tiết buổi tập")
                state.detail?.let { detail(parent,it) }
                if (!state.loading && state.detail == null && state.detailId != null) button(parent,"Tải lại chi tiết") { viewModel.openDetail(state.detailId) }
            }
        }
        if (previous.screen != state.screen) binding.workoutScroll.scrollTo(0,0)
        val entry = activity?.intent
        val workoutId = entry?.getStringExtra(MainActivity.OPEN_WORKOUT_ID)
        if (!workoutId.isNullOrBlank() && !state.loading && state.catalog.isNotEmpty()) {
            entry?.removeExtra(MainActivity.OPEN_WORKOUT_ID)
            binding.root.post { if (view != null) viewModel.openDetail(workoutId) }
        }
        if (entry?.getBooleanExtra(MainActivity.OPEN_COACH, false) == true && !state.loading && state.catalog.isNotEmpty()) {
            entry.removeExtra(MainActivity.OPEN_COACH)
            binding.root.post { if (view != null) launchCoach() }
        }
    }
    private fun history(parent: LinearLayout) {
        title(parent,"Nhật ký vận động")
        text(parent,"Mới nhất trước · Giờ Việt Nam")
        button(parent, "Camera tự nhận diện", !viewModel.locked && current.catalog.isNotEmpty()) { launchCoach() }
        button(parent,"+ Ghi buổi đã tập",!current.loading && current.catalog.isNotEmpty()) { viewModel.start() }
        button(parent,"Làm mới",!current.loading) { viewModel.refresh() }
        button(parent,"Lọc nhật ký",!current.loading){filterDialog()}
        val f=viewModel.filters
        if(f.from.isNotBlank()||f.q.isNotBlank()||f.exerciseTypeId.isNotBlank())text(parent,"Bộ lọc: ${f.from} → ${f.to} · ${f.q} · ${current.catalog.find { it.id==f.exerciseTypeId }?.name.orEmpty()}")
        if (!current.loading && current.error == null && current.history.isEmpty()) text(parent,"Chưa có buổi tập. Bắt đầu bằng một buổi bạn đã tập.")
        if (current.error != null && current.history.isNotEmpty()) text(parent,"Đang giữ danh sách đã tải trước đó; chưa làm mới thành công.")
        current.history.forEach { w -> card(parent) { body ->
            title(body,w.name,18f)
            text(body,"${dateLabel(w.startedAt)}\n${durationLabel(w.recordedDurationSeconds)} · ${w.overview.exerciseEntryCount} lượt bài · ${w.overview.confirmedSetCount} hiệp\n${w.exerciseNames.joinToString(" · ")}")
            button(body,"Xem chi tiết",!current.loading) { viewModel.openDetail(w.id) }
        } }
        if (current.nextCursor != null) button(parent,"Tải thêm buổi",!current.loading) { viewModel.refresh(true) }
    }
    private fun editor(parent: LinearLayout) {
        val d = viewModel.draft ?: return
        title(parent,if(viewModel.metadata.editId!=null)"Chỉnh sửa buổi tập"else "Ghi buổi đã tập")
        text(parent,"Nhập những gì bạn thực sự đã thực hiện.")
        val pendingCoach = viewModel.metadata.pendingCoachCaptureId != null
        button(parent, if (pendingCoach) "Tiếp tục hiệp đang ghi" else "Thêm hiệp camera tự nhận diện", !viewModel.locked) { launchCoach() }
        if (pendingCoach) button(parent, "Bỏ hiệp HLV đang dở", !viewModel.locked) {
            NutriMateOverlay(requireActivity(), "Bỏ hiệp HLV đang dở?")
                .action("Giữ lại").action("Bỏ hiệp", primary = true) { viewModel.discardPendingCoach() }.show()
        }
        card(parent) { body ->
            title(body,"Thông tin buổi",18f)
            input(body,"Tên buổi · tùy chọn",d.name,"name",max=120) { value -> viewModel.editDraft { it.copy(name=value) } }
            button(body,"Ngày: ${d.date}",!viewModel.locked) {
                val date = runCatching { LocalDate.parse(viewModel.draft!!.date) }.getOrElse { LocalDate.now(workoutZone) }
                requireActivity().nutriDate(date) { picked ->
                    viewModel.editDraft { it.copy(date = picked.toString()) }
                    viewModel.editorRefresh()
                }
            }
            button(body,"Giờ bắt đầu: ${d.time} · UTC+7",!viewModel.locked) {
                val time=runCatching { LocalTime.parse(viewModel.draft!!.time) }.getOrElse { LocalTime.now(workoutZone) }
                requireActivity().nutriTime(time) { picked ->
                    viewModel.editDraft { it.copy(time = picked.format(java.time.format.DateTimeFormatter.ofPattern("HH:mm", java.util.Locale.ROOT))) }
                    viewModel.editorRefresh()
                }
            }
            input(body,"Tổng thời lượng (phút)",d.minutes,"recordedDurationSeconds",InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL) { value -> viewModel.editDraft { it.copy(minutes=value) } }
            input(body,"Ghi chú",d.notes,"notes",InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE,max=2000) { value -> viewModel.editDraft { it.copy(notes=value) } }
        }
        title(parent,"Bài tập trong buổi",19f)
        d.items.forEachIndexed { index, item ->
            val type = current.catalog.first { it.id == item.exerciseTypeId }
            card(parent) { body ->
                title(body,"${index+1}. ${type.name}",18f)
                if (type.measurementMode == MeasurementMode.CONTINUOUS_DURATION) {
                    input(body,"Thời lượng hoạt động (giây)",item.continuousSeconds,"items[$index].continuousDurationSeconds",InputType.TYPE_CLASS_NUMBER) { value -> viewModel.editItem(index) { it.copy(continuousSeconds=value) } }
                    text(body,"Hoạt động liên tục, không tạo hiệp.")
                    if(item.timer==null)button(body,if(item.pendingTimerId!=null)"Mở lại đồng hồ"else "Ghi bằng đồng hồ",!viewModel.locked){
                        val target=viewModel.prepareTimer(index)?:return@button
                        timerLauncher.launch(Intent(ctx,ActivityTimerActivity::class.java).putExtra(MotionCaptureActivity.EXERCISE,target.exercise).putExtra(MotionCaptureActivity.CAPTURE,target.captureId).putExtra(MotionCaptureActivity.OWNER,target.ownerScope).apply {target.draftId?.let {putExtra(MotionCaptureActivity.DRAFT,it);putExtra(MotionCaptureActivity.REVISION,target.revision)}})
                    }
                    item.timer?.let {text(body,"Đồng hồ gốc: ${(it.activeDurationMs+999)/1000} giây; thời lượng xác nhận: ${item.continuousSeconds} giây.")}

                } else {
                    item.sets.forEachIndexed { si, set ->
                        val p="items[$index].sets[$si]"
                        val row=column(body)
                        title(row,"Hiệp ${si+1}",16f)
                        if (type.measurementMode == MeasurementMode.REPS) input(row,"Số lần",set.reps,"$p.confirmedReps",InputType.TYPE_CLASS_NUMBER) { value -> viewModel.editSet(index,si) { it.copy(reps=value) } }
                        input(row,if (type.measurementMode == MeasurementMode.REPS) "Giây · tùy chọn, cần nếu 0 lần" else "Thời lượng (giây)",set.seconds,"$p.recordedDurationSeconds",InputType.TYPE_CLASS_NUMBER,enabled=!viewModel.locked&&(set.analysis==null||set.analysis.measurement=="HOLD")) { value -> viewModel.editSet(index,si) { it.copy(seconds=value) } }
                        if(type.cameraAvailable&&set.analysis==null)button(row,if(set.pendingCaptureId!=null)"Mở lại hiệp camera"else "Ghi hiệp bằng camera",!viewModel.locked){
                            val target=viewModel.prepareCamera(index,si)?:return@button
                            cameraLauncher.launch(Intent(ctx,MotionCaptureActivity::class.java).putExtra(MotionCaptureActivity.EXERCISE,target.exercise).putExtra(MotionCaptureActivity.CAPTURE,target.captureId).putExtra(MotionCaptureActivity.OWNER,target.ownerScope).apply { target.draftId?.let { putExtra(MotionCaptureActivity.DRAFT,it);putExtra(MotionCaptureActivity.REVISION,target.revision) } })
                        }
                        set.analysis?.let { a->text(row,if(a.hold!=null)"Máy ghi giữ ${a.hold.qualifiedMs/1000} giây · Bạn xác nhận ${set.seconds} giây"else "Máy đếm ${a.machineReps} · Bạn xác nhận ${set.reps} · Kết quả máy được giữ nguyên.") }
                        row.addView(MaterialCheckBox(ctx).apply { setText(com.winnix.base.R.string.workout_ended_early);isChecked=set.endedEarly;isEnabled=!viewModel.locked;setOnCheckedChangeListener { _,checked -> viewModel.editSet(index,si) { it.copy(endedEarly=checked) } } })
                        button(row,"Bỏ hiệp ${si+1}",!viewModel.locked) { viewModel.removeSet(index,si) }
                    }
                    button(body,"+ Thêm hiệp",!viewModel.locked && item.sets.size<50) { viewModel.addSet(index) }
                }
                button(body,"Bỏ bài ${type.name}",!viewModel.locked) { viewModel.removeItem(index) }
            }
        }
        button(parent,"+ Thêm bài tập",!viewModel.locked && d.items.size<50) { viewModel.picker() }
        text(parent,if(viewModel.metadata.editId!=null)"Bản sửa giữ trên máy · Chưa cập nhật buổi" else if(viewModel.metadata.draftId!=null)"Nháp hệ thống · phiên bản ${viewModel.metadata.draftRevision}" else "Giữ trên máy · Chưa hoàn tất")
        if(viewModel.metadata.editId==null)button(parent,"Lưu nháp lên hệ thống",!viewModel.locked){viewModel.saveServerDraft()}
        button(parent,"Xem tổng kết →",!viewModel.locked) { viewModel.showReview() }
    }
    private fun picker(parent: LinearLayout) {
        title(parent,"Chọn bài tập")
        button(parent,"← Về buổi đang nhập") { viewModel.editor() }
        val list=LinearLayout(ctx).apply { orientation=LinearLayout.VERTICAL }
        fun show(query: String) {
            list.removeAllViews()
            current.catalog.filter { it.name.contains(query,ignoreCase=true) }.forEach { e -> card(list) { body ->
                title(body,e.name,18f);text(body,e.instructions)
                button(body,when(e.measurementMode) { MeasurementMode.REPS -> "Chọn · Số lần / hiệp";MeasurementMode.DURATION -> "Chọn · Giây / hiệp";else -> "Chọn · Hoạt động liên tục" }) { viewModel.choose(e) }
            } }
        }
        input(parent,"Tìm theo tên bài","",enabled=true) { show(it) }
        parent.addView(list);show("")
    }
    private fun review(parent: LinearLayout) {
        val request=viewModel.review ?: return
        title(parent,"Kiểm tra trước khi lưu")
        button(parent,"Chỉnh nội dung",!viewModel.locked) { viewModel.editor() }
        card(parent) { body ->
            title(body,request.name ?: "Buổi tập ${viewModel.draft?.date}",18f)
            text(body,"${dateLabel(java.time.OffsetDateTime.parse(request.startedAt).toInstant().toString())}\n${durationLabel(request.recordedDurationSeconds)} · ${request.items.size} lượt bài · ${request.items.sumOf { it.sets.size }} hiệp")
        }
        request.items.forEachIndexed { index,i ->
            val type=current.catalog.first { it.id==i.exerciseTypeId }
            card(parent) { body ->
                title(body,"${index+1}. ${type.name}",18f)
                if (type.measurementMode==MeasurementMode.CONTINUOUS_DURATION) text(body,durationLabel(i.continuousDurationSeconds!!))
                else i.sets.forEachIndexed { si,s -> text(body,"Hiệp ${si+1}: "+if (type.measurementMode==MeasurementMode.REPS) "${s.confirmedReps} lần"+(s.recordedDurationSeconds?.let { " · ${durationLabel(it)}" } ?: "") else durationLabel(s.recordedDurationSeconds!!)) }
            }
        }
        request.notes?.let { text(parent,it) }
        if (viewModel.awaitingConfirmation) text(parent,"Lần gửi chưa được xác nhận. Nội dung được giữ cố định; thử lại xác minh đúng lần gửi.")
        button(parent,if (viewModel.awaitingConfirmation) "Thử lại đúng lần gửi" else "Xác nhận lưu",!current.loading) { viewModel.save() }
    }
    private fun detail(parent: LinearLayout,w: WorkoutDetail) {
        card(parent) { body ->
            title(body,w.name,19f);text(body,"${dateLabel(w.startedAt)} · Giờ Việt Nam\n${durationLabel(w.recordedDurationSeconds)} · ${w.overview.exerciseEntryCount} lượt bài · ${w.overview.confirmedSetCount} hiệp\nBuổi nội bộ · Đã hoàn tất")
        }
        w.coachEnergy?.let { energy ->
            card(parent) { body ->
                title(body, "Kcal vận động ước tính", 18f)
                val format = java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("vi-VN"))
                    .apply { maximumFractionDigits = 1 }
                val kcal = energy.activeKcal
                val weight = energy.weightKg
                when {
                    kcal != null && weight != null -> {
                        title(body, "${format.format(kcal)} kcal", 24f)
                        val basis = energy.met?.let { " · ${format.format(it)} MET" }.orEmpty()
                        text(body, "${format.format(energy.observedMovementMs / 1000.0)} giây có dữ liệu tính · ${format.format(weight)} kg$basis")
                        if (energy.recordedSteps != null) text(body, "${energy.measuredSteps}/${energy.recordedSteps} bước có dữ liệu camera hoặc đồng hồ.")
                        else text(body, "Tính cho các hiệp camera, trên mức tiêu hao khi nghỉ.")
                    }
                    energy.status == "MISSING_WEIGHT" -> text(body, "Chưa đủ dữ liệu để ước tính. Cần cân nặng trong hồ sơ.")
                    else -> text(body, "Chưa đủ dữ liệu để ước tính. Camera chưa quan sát đủ lần tập.")
                }
            }
        }
        w.items.forEach { i -> card(parent) { body ->
            title(body,"${i.position}. ${i.exerciseNameSnapshot}",18f)
            if (i.measurementModeSnapshot==MeasurementMode.CONTINUOUS_DURATION) text(body,"Liên tục · ${durationLabel(i.continuousDurationSeconds!!)}")
            else {
                i.sets.forEach { s -> text(body,"Hiệp ${s.position}: "+(if (i.measurementModeSnapshot==MeasurementMode.REPS) "${s.confirmedReps} lần"+(s.recordedDurationSeconds?.let { " · ${durationLabel(it)}" } ?: "") else durationLabel(s.recordedDurationSeconds!!))+(if(s.endedEarly) " · Kết thúc sớm" else "")) }
                i.sets.filter { it.analysis!=null }.forEach { s->val a=s.analysis!!;text(body,if(a.hold!=null)"Hiệp ${s.position} — giữ đạt tiêu chí ${a.hold.qualifiedMs/1000} giây; cần điều chỉnh ${a.hold.needsAdjustmentMs/1000}; chưa quan sát ${a.hold.unobservedMs/1000}; xác nhận ${s.recordedDurationSeconds} giây\n${a.modelId} · ${a.algorithmVersion}"else "Hiệp ${s.position} — máy: ${a.machineReps}, xác nhận: ${s.confirmedReps}\nĐáp ứng tiêu chí đã kiểm: ${a.meetsCriteriaReps}; cần điều chỉnh: ${a.needsAdjustmentReps}; chưa đủ dữ liệu: ${a.unassessedReps}\n${a.modelId} · ${a.algorithmVersion}")
                    a.repetitions.forEach { r->text(body,"Lần ${r.index}: ${assessmentLabel(r.status)}"+(if(r.feedbackCodes.isEmpty())""else " — "+r.feedbackCodes.joinToString { feedbackLabel(it) })) }
                }
                if (i.measurementModeSnapshot==MeasurementMode.REPS) text(body,"Tổng lượt bài: ${i.sets.sumOf { it.confirmedReps!! }} lần")
            }
        } }
        w.items.filter {it.timer!=null}.forEach {text(parent,"${it.exerciseNameSnapshot}: đồng hồ gốc ${(it.timer!!.activeDurationMs+999)/1000} giây; xác nhận ${it.continuousDurationSeconds} giây.")}
        w.notes?.let { card(parent) { body -> title(body,"Ghi chú",18f);text(body,it) } }
        if (w.trainingSessionId == null) button(parent,"Sửa buổi tập",!viewModel.locked){
            if(current.hasRecovery)NutriMateOverlay(requireActivity(), "Thay nội dung giữ trên máy?").message("Bắt đầu sửa buổi này sẽ thay nội dung đang giữ trên máy.").action("Giữ lại").action("Bắt đầu sửa", primary = true) { viewModel.editWorkout()}.show() else viewModel.editWorkout()
        }
        button(parent,"Xóa buổi tập",!viewModel.locked){NutriMateOverlay(requireActivity(), "Xóa buổi ${w.name}?").message("Buổi sẽ rời nhật ký và báo cáo.").action("Giữ lại").action("Xóa buổi", primary = true) { viewModel.deleteWorkout()}.show()}
        button(parent,"Về nhật ký") { viewModel.history() }
    }
    private fun drafts(parent: LinearLayout){
        title(parent,"Bản nháp trên hệ thống")
        text(parent,"Mở được trên Android/web; chưa tính vào báo cáo.")
        button(parent,"Làm mới bản nháp",!current.loading){viewModel.showDrafts()}
        if(!current.loading&&current.error==null&&current.drafts.isEmpty())text(parent,"Chưa có bản nháp đã lưu lên hệ thống.")
        current.drafts.forEach { d->card(parent){body->title(body,d.name,18f);text(body,"Phiên bản ${d.revision} · ${dateLabel(d.updatedAt)}")
            button(body,"Mở bản nháp",!viewModel.locked){if(current.hasRecovery)NutriMateOverlay(requireActivity(), "Mở bản nháp hệ thống?").message("Thay nội dung đang giữ trên máy.").action("Giữ nội dung").action("Mở bản nháp", primary = true) { viewModel.openDraft(d.id)}.show()else viewModel.openDraft(d.id)}
            button(body,"Xóa bản nháp",!viewModel.locked){NutriMateOverlay(requireActivity(), "Xóa nháp ${d.name}?").action("Giữ lại").action("Xóa nháp", primary = true) { viewModel.deleteDraft(d)}.show()}
        } }
    }
    private fun report(parent: LinearLayout){
        title(parent,"Tiến độ tuần")
        text(parent,"Buổi nội bộ đã hoàn tất · Giờ Việt Nam · Tuần từ thứ Hai")
        button(parent,"Tuần từ ${viewModel.week}",!current.loading){val date=LocalDate.parse(viewModel.week);requireActivity().nutriDate(date) { viewModel.showReport(it.toString()) }}
        button(parent,"Làm mới báo cáo",!current.loading){viewModel.showReport()}
        val sources = listOf("ALL" to "Mọi nguồn đủ điều kiện", "INTERNAL" to "Nội bộ", "HEALTH_CONNECT" to "Health Connect")
        val sourceIndex = sources.indexOfFirst { it.first == viewModel.reportSource }.coerceAtLeast(0)
        button(parent, "Nguồn: " + sources[sourceIndex].second) {
            requireActivity().nutriChoice("Nguồn báo cáo", sources.map { it.second }, sourceIndex) {
                viewModel.reportSource(sources[it].first)
            }
        }
        current.combined?.let {c->
            val source=viewModel.reportSource
            val count=when(source){"INTERNAL"->c.internalWorkoutCount;"HEALTH_CONNECT"->c.externalWorkoutCount;else->c.workoutCount}
            card(parent){body->title(body,"$count buổi · nguồn đã chọn",20f)
                if(source!="HEALTH_CONNECT")text(body,"Nội bộ: ${c.internalWorkoutCount} buổi · ${durationLabel(c.internalRecordedSeconds)}")
                if(source!="INTERNAL")text(body,"Health Connect: ${c.externalWorkoutCount} buổi · khoảng nguồn ${durationLabel(c.sourceIntervalSeconds)}")
                text(body,"Hai định nghĩa thời lượng được trình bày riêng; bản nghi trùng/chưa xác minh không được cộng thêm.")
                c.days.filter {it.internalCount+it.externalCount>0}.forEach {d->
                    text(body,"${d.date}: "+when(source){"INTERNAL"->"${d.internalCount} nội bộ";"HEALTH_CONNECT"->"${d.externalCount} từ nguồn";else->"${d.internalCount} nội bộ · ${d.externalCount} từ nguồn"})
                    if(source!="HEALTH_CONNECT"&&d.internalCount>0)button(body,"Xem nội bộ ${d.date}"){viewModel.openReportDay(d.date)}
                    if(source!="INTERNAL"&&d.externalCount>0)button(body,"Xem buổi nguồn ${d.date}"){startActivity(Intent(ctx,com.winnix.base.ui.health.HealthConnectActivity::class.java).putExtra("reportDate",d.date))}
                }
            }
        }
        if(viewModel.reportSource!="HEALTH_CONNECT")current.report?.let { w->
            card(parent){body->title(body,"${w.workoutCount} buổi đã ghi",20f);text(body,"${durationLabel(w.recordedDurationSeconds)} · ${w.recordedDayCount} ngày có bản ghi")}
            w.days.forEach { d->card(parent){body->title(body,d.date,16f);text(body,if(d.workoutCount>0)"${d.workoutCount} buổi · ${durationLabel(d.recordedDurationSeconds)}"else "Chưa có dữ liệu ghi nhận");if(d.workoutCount>0)button(body,"Xem các buổi ngày này"){viewModel.openReportDay(d.date)}} }
            text(parent,"Ngày chưa có bản ghi chưa đủ căn cứ kết luận bạn không tập. Nháp và buổi đã xóa không được tính.")
        }
    }
    private fun filterDialog() {
        val layout = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        val filters = viewModel.filters
        var from = filters.from
        var to = filters.to
        fun dateButton(label: String, currentDate: () -> String, update: (String) -> Unit) {
            lateinit var field: TextView
            fun caption(value: String) = "$label · " + value.ifBlank { "Chọn ngày" }
            field = button(layout, caption(currentDate())) {
                val date = runCatching { LocalDate.parse(currentDate()) }.getOrElse { LocalDate.now(workoutZone) }
                requireActivity().nutriDate(date, clear = {
                    update("")
                    field.text = caption("")
                }) { selection ->
                    update(selection.toString())
                    field.text = caption(selection.toString())
                }
            }
        }
        dateButton("Từ ngày", { from }) { from = it }
        dateButton("Đến ngày", { to }) { to = it }
        val query = input(layout, "Tên buổi cần tìm", filters.q, enabled = true, max = 120) {}
        val types = listOf("" to "Tất cả bài tập") + current.catalog.map { it.id to it.name }
        var selected = types.indexOfFirst { it.first == filters.exerciseTypeId }.coerceAtLeast(0)
        lateinit var exercise: TextView
        exercise = button(layout, "Bài tập: " + types[selected].second) {
            requireActivity().nutriChoice("Bài tập trong buổi", types.map { it.second }, selected) { index ->
                selected = index
                exercise.text = "Bài tập: " + types[selected].second
            }
        }
        NutriMateOverlay(requireActivity(), "Lọc nhật ký").content(layout)
            .action("Hủy")
            .action("Xóa bộ lọc") { viewModel.applyFilters(WorkoutFilter()) }
            .action("Áp dụng", primary = true) {
                viewModel.applyFilters(WorkoutFilter(from, to, query.text.toString().trim(), types[selected].first))
            }.show()
    }

    private fun sessionDialog() {
        val layout = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        val active = viewModel.sessions.session.value
        val base = input(layout, "Địa chỉ API", active?.baseUrl ?: "http://10.0.2.2:3002/", enabled = true) {}
        val token = input(layout, "Mã phiên thử nghiệm", active?.accessToken.orEmpty(),
            type = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD, enabled = true) {}
        val validation = text(layout, "").apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        NutriMateOverlay(requireActivity(), "Phiên phát triển").content(layout)
            .action("Hủy")
            .action("Xóa phiên") { viewModel.sessions.setDevelopmentSession(base.text.toString(), "") }
            .submit("Dùng phiên") {
                try {
                    viewModel.sessions.setDevelopmentSession(base.text.toString(), token.text.toString())
                    true
                } catch (error: IllegalArgumentException) {
                    validation.text = error.message
                    false
                }
            }.show()
    }
}
