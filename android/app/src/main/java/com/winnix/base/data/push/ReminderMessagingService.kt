package com.winnix.base.data.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.winnix.base.ui.core.ProductActivity

class ReminderMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        PushEnrollment.queueRefresh(this)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val id = message.data["notification_id"] ?: return
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return
        if (!runCatching { PushEnrollment.unreadReminder(this, id) }.getOrDefault(false)) return
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "Lịch nhắc NutriMate", NotificationManager.IMPORTANCE_DEFAULT),
        )
        val screen = Intent(this, ProductActivity::class.java)
            .putExtra(ProductActivity.OPEN_NOTIFICATIONS, true)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val click = PendingIntent.getActivity(this, 0, screen, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Lịch nhắc NutriMate")
            .setContentText("Mở hộp thư để xem lịch nhắc của bạn.")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(click).setAutoCancel(true).setOnlyAlertOnce(true).build()
        runCatching { manager.notify(id, 1, notification) }
    }

    private companion object { const val CHANNEL = "nutrimate_reminders" }
}
