package com.winnix.base.ui.product

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.widget.MediaController
import android.widget.VideoView
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.winnix.base.BuildConfig
import com.winnix.base.ui.core.ProductActivity
import org.json.JSONObject

private val exerciseGroups = linkedMapOf("WARMUP" to "Khởi động", "MAIN" to "Bài chính", "COOLDOWN" to "Giãn cơ")

internal fun ProductActivity.renderWorkoutLibrary(state: ProductUiState) {
    WorkoutUi.heading(content, "Thư viện bài tập", 30f)
    val items = state.data.objects("items")
    if (items.isEmpty() && !state.busy) label("Thư viện chưa có bài tập.")
    for ((code, name) in exerciseGroups) {
        val group = items.filter { it.optString("category") == code }
        if (group.isEmpty()) continue
        val card = WorkoutUi.card(content)
        WorkoutUi.heading(card, name)
        group.forEach { exercise ->
            workoutAction(card, exercise.optString("name")) {
                show(ProductPage.WORKOUT_EXERCISE, exercise.getString("code"))
            }
        }
    }
}

internal fun ProductActivity.renderWorkoutExercise(state: ProductUiState) {
    workoutAction(content, "Về thư viện") { show(ProductPage.WORKOUT_LIBRARY) }
    val exercise = state.data
    val name = exercise.optString("name")
    if (name.isBlank()) return
    WorkoutUi.heading(content, name, 30f)
    val category = listOfNotNull(exerciseGroups[exercise.optString("category")], exercise.optString("muscles"))
        .filter(String::isNotBlank).joinToString(" · ")
    content.addView(WorkoutUi.text(this, category, color = WorkoutUi.muted), WorkoutUi.item(this))
    for (variant in exercise.objects("variants")) {
        val card = WorkoutUi.card(content)
        WorkoutUi.heading(card, variant.optString("name"))
        fun detail(value: String) {
            if (value.isNotBlank()) card.addView(WorkoutUi.text(this, value), WorkoutUi.item(this))
        }
        variant.optString("equipment").takeIf(String::isNotBlank)?.let { detail("Vật hỗ trợ · $it") }
        detail(variant.optString("instructions"))
        variant.optString("commonMistakes").takeIf(String::isNotBlank)?.let { detail("Lỗi thường gặp · $it") }
        detail(if (variant.optString("measurement") == "SECONDS") "Tính theo giây" else "Tính theo lần")
        for (media in variant.objects("media")) {
            workoutAction(card, "Xem minh họa · " + media.optString("publisher"), WorkoutUi.Action.PRIMARY) {
                openWorkoutMedia(variant.optString("name"), media)
            }
            workoutAction(card, "Nguồn · " + media.optString("publisher")) { openWorkoutSource(media.optString("source")) }
        }
    }
}

private fun ProductActivity.openWorkoutSource(url: String) {
    val uri = Uri.parse(url)
    if (uri.scheme != "https") return
    try {
        startActivity(Intent(Intent.ACTION_VIEW, uri))
    } catch (_: ActivityNotFoundException) {
        toast("Thiết bị chưa có ứng dụng mở nguồn video.")
    }
}

private fun ProductActivity.openWorkoutMedia(title: String, media: JSONObject) {
    val clip = media.optString("clip")
    val video = Uri.parse(media.optString("video"))
    val local = Regex("[a-z][a-z0-9_-]*\\.mp4").matches(clip)
    val direct = video.scheme == "https" && video.path?.endsWith(".mp4", ignoreCase = true) == true
    if (!local && !direct) {
        openWorkoutSource(media.optString("video", media.optString("source")))
        return
    }

    val player = VideoView(this)
    val dialog = MaterialAlertDialogBuilder(this).setTitle(title).setView(player)
        .setNegativeButton("Đóng", null).create()
    val handler = Handler(Looper.getMainLooper())
    val start = if (local) 0 else media.optInt("start") * 1000
    val end = if (local) 0 else media.optInt("end") * 1000
    val limit = object : Runnable {
        override fun run() {
            if (!dialog.isShowing) return
            if (player.isPlaying && end > start && player.currentPosition >= end) {
                player.pause()
                player.seekTo(start)
            }
            handler.postDelayed(this, 120)
        }
    }
    player.setMediaController(MediaController(this).apply { setAnchorView(player) })
    player.setOnPreparedListener {
        if (start > 0) player.seekTo(start)
        player.start()
        if (end > start) handler.post(limit)
    }
    player.setOnErrorListener { _, _, _ ->
        toast("Không phát được đoạn minh họa.")
        dialog.dismiss()
        true
    }
    dialog.setOnDismissListener {
        handler.removeCallbacks(limit)
        player.stopPlayback()
    }
    dialog.show()
    val uri = if (local) Uri.parse(BuildConfig.BASE_URL.trimEnd('/') + "/workout-media/" + clip) else video
    player.setVideoURI(uri)
}
