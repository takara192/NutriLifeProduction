package com.winnix.base.data.motion

import android.content.Context
import android.util.AtomicFile
import com.winnix.base.domain.motion.ActivityTimerSnapshot
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

@Singleton class ActivityTimerStore @Inject constructor(@ApplicationContext context: Context){
    private val directory=File(context.noBackupFilesDir,"activity-timers").apply {mkdirs()}
    private fun file(owner: String,id: String): AtomicFile {require(owner.matches(Regex("[a-f0-9]{64}")));require(id.matches(Regex("[a-fA-F0-9-]{36}")));val hash=MessageDigest.getInstance("SHA-256").digest((owner+id).toByteArray()).joinToString(""){"%02x".format(it)};return AtomicFile(File(directory,"$hash.json"))}
    fun read(owner: String,id: String): ActivityTimerSnapshot?=runCatching {Json.decodeFromString<ActivityTimerSnapshot>(file(owner,id).openRead().bufferedReader().use {it.readText()})}.getOrNull()
    fun write(owner: String,s: ActivityTimerSnapshot): Boolean {val target=file(owner,s.captureId);var out: java.io.FileOutputStream?=null;return try{out=target.startWrite();out.write(Json.encodeToString(s).toByteArray());target.finishWrite(out);true}catch(_: Exception){target.failWrite(out);false}}
    fun clear(owner: String,id: String){file(owner,id).delete()}
}
