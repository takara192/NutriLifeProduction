package com.winnix.base.ui.product

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.widget.MediaController
import android.widget.VideoView
import androidx.appcompat.app.AlertDialog
import com.winnix.base.BuildConfig
import com.winnix.base.ui.core.ProductActivity
import org.json.JSONObject

private val exerciseGroups = linkedMapOf("WARMUP" to "Khởi động", "MAIN" to "Bài chính", "COOLDOWN" to "Giãn cơ")

internal fun ProductActivity.renderWorkoutV2Library(state: ProductUiState) {
    action("Về Vận động") { show(ProductPage.WORKOUT) }
    val items = state.data.objects("items")
    if (items.isEmpty() && !state.busy) label("Thư viện chưa có bài tập.")
    for ((code, name) in exerciseGroups) {
        val group = items.filter { it.optString("category") == code }
        if (group.isEmpty()) continue
        title(name)
        group.forEach { exercise ->
            action(exercise.optString("name")) {
                show(ProductPage.WORKOUT_EXERCISE_V2, exercise.getString("code"))
            }
        }
    }
}

internal fun ProductActivity.renderWorkoutV2Exercise(state: ProductUiState) {
    action("Về thư viện") { show(ProductPage.WORKOUT_LIBRARY_V2) }
    val exercise = state.data
    val name = exercise.optString("name")
    if (name.isBlank()) return
    title(name)
    label(listOfNotNull(exerciseGroups[exercise.optString("category")], exercise.optString("muscles")).joinToString(" · "))
    for (variant in exercise.objects("variants")) {
        title(variant.optString("name"))
        variant.optString("equipment").takeIf(String::isNotBlank)?.let { label("Vật hỗ trợ · $it") }
        label(variant.optString("instructions"))
        variant.optString("commonMistakes").takeIf(String::isNotBlank)?.let { label("Lỗi thường gặp · $it") }
        label(if (variant.optString("measurement") == "SECONDS") "Tính theo giây" else "Tính theo lần")
        for (media in variant.objects("media")) {
            action("Xem minh họa · " + media.optString("publisher")) { openWorkoutV2Media(variant.optString("name"), media) }
            action("Nguồn · " + media.optString("publisher")) { openWorkoutV2Source(media.optString("source")) }
        }
    }
}

private fun ProductActivity.openWorkoutV2Source(url: String) {
    val uri = Uri.parse(url)
    if (uri.scheme != "https") return
    try {
        startActivity(Intent(Intent.ACTION_VIEW, uri))
    } catch (_: ActivityNotFoundException) {
        toast("Thiết bị chưa có ứng dụng mở nguồn video.")
    }
}

private fun ProductActivity.openWorkoutV2Media(title: String, media: JSONObject) {
    val clip = media.optString("clip")
    val video = Uri.parse(media.optString("video"))
    val local = Regex("[a-z][a-z0-9_-]*\\.mp4").matches(clip)
    val direct = video.scheme == "https" && video.path?.endsWith(".mp4", ignoreCase = true) == true
    if (!local && !direct) {
        openWorkoutV2Source(media.optString("video", media.optString("source")))
        return
    }

    val player = VideoView(this)
    val dialog = AlertDialog.Builder(this).setTitle(title).setView(player)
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
    val uri = if (local) Uri.parse(BuildConfig.BASE_URL.trimEnd('/') + "/workout-v2-media/" + clip) else video
    player.setVideoURI(uri)
}
