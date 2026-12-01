package com.winnix.base.data.workout

import android.content.Context
import android.util.AtomicFile
import com.winnix.base.domain.workout.LocalWorkoutWorkspace
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class WorkoutLocalStore @Inject constructor(@ApplicationContext context: Context) {
    private val folder=File(context.noBackupFilesDir,"workout-workspaces").apply { mkdirs() }
    private val json=Json { ignoreUnknownKeys=true;encodeDefaults=true }
    fun scope(baseUrl: String,serverScope: String): String {
        require(serverScope.matches(Regex("[a-f0-9]{64}")))
        return MessageDigest.getInstance("SHA-256").digest((baseUrl+"|"+serverScope).toByteArray()).joinToString("") { "%02x".format(it) }
    }
    private fun file(scope: String): AtomicFile { require(scope.matches(Regex("[a-f0-9]{64}")));return AtomicFile(File(folder,"$scope.json")) }
    fun read(scope: String): LocalWorkoutWorkspace? = try { json.decodeFromString<LocalWorkoutWorkspace>(file(scope).openRead().bufferedReader().use { it.readText() }).takeIf { it.version==2&&(it.draft!=null||it.pending!=null) } } catch (_: Exception) { null }
    fun write(scope: String,workspace: LocalWorkoutWorkspace): Boolean {
        val target=file(scope);var output: java.io.FileOutputStream?=null
        return try { output=target.startWrite();output.write(json.encodeToString(workspace).toByteArray());target.finishWrite(output);true } catch (_: Exception) { target.failWrite(output);false }
    }
    fun clear(scope: String) { file(scope).delete() }
}
