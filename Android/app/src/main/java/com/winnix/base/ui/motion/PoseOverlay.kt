package com.winnix.base.ui.motion

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import android.view.View
import com.winnix.base.domain.motion.PoseObservation
import kotlin.math.max

class PoseOverlay @JvmOverloads constructor(context: Context,attrs: AttributeSet?=null): View(context,attrs) {
    @Volatile private var observation: PoseObservation?=null
    @Volatile var mirrored=false
    private val line=Paint(Paint.ANTI_ALIAS_FLAG).apply { color=Color.rgb(104,255,179);strokeWidth=5f }
    private val point=Paint(Paint.ANTI_ALIAS_FLAG).apply { color=Color.WHITE }
    fun update(value: PoseObservation){observation=value;postInvalidate()}
    override fun onDraw(canvas: Canvas){
        super.onDraw(canvas);val frame=observation?:return;if(frame.width<=0||frame.height<=0)return
        val scale=max(width.toFloat()/frame.width,height.toFloat()/frame.height)
        val offsetX=(width-frame.width*scale)/2;val offsetY=(height-frame.height*scale)/2
        val connections=listOf(11 to 12,11 to 13,13 to 15,12 to 14,14 to 16,11 to 23,12 to 24,23 to 24,23 to 25,25 to 27,24 to 26,26 to 28)
        for(pose in frame.poses){
            fun x(i: Int): Float {val result=pose[i].x*frame.width*scale+offsetX;return if(mirrored)width-result else result}
            fun y(i: Int)=pose[i].y*frame.height*scale+offsetY
            for((a,b) in connections)if(pose.size>max(a,b)&&pose[a].visibility>=0.65&&pose[b].visibility>=0.65)canvas.drawLine(x(a),y(a),x(b),y(b),line)
            for(i in pose.indices)if(pose[i].visibility>=0.65)canvas.drawCircle(x(i),y(i),6f,point)
        }
    }
}
