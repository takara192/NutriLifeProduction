package com.winnix.base.ui.motion

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.speech.tts.TextToSpeech

/** Local installed speech voice only; a short tone is the fallback. No frame is sent anywhere. */
class MotionAudio(context: Context): AutoCloseable {
    var enabled=true
    private var closed=false
    private var voiceReady=false
    private var vietnamese=true
    private val tone=runCatching { ToneGenerator(AudioManager.STREAM_MUSIC,75) }.getOrNull()
    private var speech: TextToSpeech?=null
    init {
        speech=TextToSpeech(context.applicationContext){status->
            if(status==TextToSpeech.SUCCESS&&!closed){
                val engine=speech
                val voices=runCatching {engine?.voices.orEmpty().filter {!it.isNetworkConnectionRequired} }.getOrDefault(emptyList())
                val selected=voices.firstOrNull {it.locale.language=="vi"}?:voices.firstOrNull {it.locale.language=="en"}
                if(selected!=null){engine?.voice=selected;vietnamese=selected.locale.language=="vi";voiceReady=true}
            }
        }
    }
    fun announce(vi: String,en: String=vi,ack: Boolean=false){
        if(!enabled||closed)return
        if(voiceReady)speech?.speak(if(vietnamese)vi else en,TextToSpeech.QUEUE_FLUSH,null,"motion-cue")
        else tone?.startTone(if(ack)ToneGenerator.TONE_PROP_ACK else ToneGenerator.TONE_PROP_BEEP,180)
    }
    fun stop(){speech?.stop()}
    override fun close(){closed=true;speech?.stop();speech?.shutdown();tone?.release()}
}
