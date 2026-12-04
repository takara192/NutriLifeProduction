package com.winnix.base.data.health

import android.content.Context
import android.util.AtomicFile
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

@Serializable data class HealthState(val scopeId: String=UUID.randomUUID().toString(),val changesToken: String?=null)
class HealthLocalState(context: Context,owner: String){
    init {require(owner.matches(Regex("[a-f0-9]{64}")))}
    private val folder=File(context.noBackupFilesDir,"health-connect").apply {mkdirs()}
    private val file=AtomicFile(File(folder,"$owner.json"))
    var value: HealthState=runCatching {Json.decodeFromString<HealthState>(file.openRead().bufferedReader().use {it.readText()})}.getOrElse {HealthState()};private set
    init {save(value)}
    fun save(next: HealthState){var out: java.io.FileOutputStream?=null;try{out=file.startWrite();out.write(Json.encodeToString(next).toByteArray());file.finishWrite(out);value=next}catch(e: Exception){file.failWrite(out);throw e}}
}
