package com.winnix.base.data.motion

import android.content.Context
import android.util.AtomicFile
import com.winnix.base.domain.motion.MotionSnapshot
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class MotionCaptureStore @Inject constructor(@ApplicationContext context: Context) {
    private val directory=File(context.noBackupFilesDir,"motion-captures").apply { mkdirs() }
    private val json=Json { ignoreUnknownKeys=true;encodeDefaults=true }
    private val preferences=context.getSharedPreferences("motion-controller",Context.MODE_PRIVATE)
    val controllerId: String=preferences.getString("id",null)?:java.util.UUID.randomUUID().toString().also { preferences.edit().putString("id",it).apply() }
    private fun file(scope: String,captureId: String): AtomicFile {
        require(scope.matches(Regex("[a-f0-9]{64}")));require(captureId.matches(Regex("[a-fA-F0-9-]{36}")))
        val name=MessageDigest.getInstance("SHA-256").digest((scope+captureId).toByteArray()).joinToString(""){"%02x".format(it)}
        return AtomicFile(File(directory,"$name.json"))
    }
    @Synchronized fun read(scope: String,id: String): MotionSnapshot?=try { json.decodeFromString<MotionSnapshot>(file(scope,id).openRead().bufferedReader().use { it.readText() }).takeIf { it.captureId==id } }catch(_: Exception){null}
    @Synchronized fun write(scope: String,value: MotionSnapshot): Boolean {
        val target=file(scope,value.captureId);var output: java.io.FileOutputStream?=null
        return try { output=target.startWrite();output.write(json.encodeToString(value).toByteArray());target.finishWrite(output);true }catch(_: Exception){target.failWrite(output);false}
    }
    @Synchronized fun clear(scope: String,id: String){file(scope,id).delete()}
}
