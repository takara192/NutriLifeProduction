package com.winnix.base.domain.motion

import kotlin.math.*

object PoseFeatures {
    fun angle(a: Pair<Double,Double>,b: Pair<Double,Double>,c: Pair<Double,Double>): Double? {
        val ux=a.first-b.first;val uy=a.second-b.second;val vx=c.first-b.first;val vy=c.second-b.second
        val norm=hypot(ux,uy)*hypot(vx,vy)
        return if(norm<1e-6)null else Math.toDegrees(acos(((ux*vx+uy*vy)/norm).coerceIn(-1.0,1.0)))
    }
    fun extract(o: PoseObservation,exercise: String,side: String?)=inspect(o,exercise,side).features
    fun inspect(o: PoseObservation,exercise: String,preferredSide: String?): PoseInspection {
        fun reject(issue: PoseIssue)=PoseInspection(null,issue)
        if(o.poses.isEmpty())return reject(PoseIssue.NO_PERSON)
        if(o.poses.size!=1)return reject(PoseIssue.MULTIPLE_PEOPLE)
        if(o.width<=0||o.height<=0||o.poses[0].size!=33)return reject(PoseIssue.MISSING_JOINTS)
        val points=o.poses[0]
        fun confidence(ids: List<Int>)=ids.minOf {min(points[it].visibility,points[it].presence)}
        fun valid(ids: List<Int>): PoseIssue? = if(!confidence(ids).isFinite()||confidence(ids)<.65f)PoseIssue.LOW_CONFIDENCE else if(ids.any { !points[it].x.isFinite()||!points[it].y.isFinite()||points[it].x !in .015f.. .985f||points[it].y !in .015f.. .985f })PoseIssue.OUT_OF_FRAME else null
        fun p(i: Int)=points[i].x.toDouble()*o.width to points[i].y.toDouble()*o.height
        fun a(i: Int,j: Int,k: Int)=angle(p(i),p(j),p(k))
        if(exercise=="jumping_jack"){
            val ids=listOf(11,12,15,16,23,24,27,28);valid(ids)?.let {return reject(it)}
            val shoulders=abs(p(11).first-p(12).first)
            if(shoulders<o.width*.12)return reject(PoseIssue.NEED_SIDE_VIEW)
            val arms=min(a(15,11,23)?:return reject(PoseIssue.MISSING_JOINTS),a(16,12,24)?:return reject(PoseIssue.MISSING_JOINTS))
            val feet=abs(p(27).first-p(28).first)/shoulders
            return PoseInspection(MotionFeatures(arms,180.0,"BOTH",confidence(ids)>=.8f,startReady=feet<=1.15,rangeReached=feet>=1.4))
        }
        if(exercise=="lunge"){
            val ids=listOf(11,12,23,24,25,26,27,28);valid(ids)?.let {return reject(it)}
            if((points[11].y+points[12].y)/2>=(points[23].y+points[24].y)/2)return reject(PoseIssue.NEED_SIDE_VIEW)
            val knee=min(a(23,25,27)?:return reject(PoseIssue.MISSING_JOINTS),a(24,26,28)?:return reject(PoseIssue.MISSING_JOINTS))
            return PoseInspection(MotionFeatures(knee,180.0,"BOTH",confidence(ids)>=.8f))
        }
        fun ids(right: Boolean): List<Int> {
            val d=if(right)1 else 0
            return (when(exercise){"push_up"->listOf(11,13,15,23,27);"plank"->listOf(11,13,15,23,25,27);else->listOf(11,23,25,27)}).map {it+d}
        }
        val side=preferredSide?.takeIf {it in listOf("LEFT","RIGHT")}?:if(confidence(ids(false))>=confidence(ids(true)))"LEFT"else "RIGHT"
        val right=side=="RIGHT";val d=if(right)1 else 0;val required=ids(right)
        valid(required)?.let {return reject(it)}
        val shoulder=11+d;val elbow=13+d;val wrist=15+d;val hip=23+d;val knee=25+d;val ankle=27+d
        val body=a(shoulder,hip,ankle)?:return reject(PoseIssue.MISSING_JOINTS)
        val joint: Double
        var qualified=true
        when(exercise){
            "squat"->{
                if(points[shoulder].y>=points[hip].y||points[hip].y>=points[ankle].y||abs(points[ankle].y-points[shoulder].y)<.18)return reject(PoseIssue.NEED_SIDE_VIEW)
                joint=a(hip,knee,ankle)?:return reject(PoseIssue.MISSING_JOINTS)
            }
            "glute_bridge"->{
                if(abs(p(knee).first-p(shoulder).first)<o.width*.15||points[shoulder].y<points[knee].y-.03)return reject(PoseIssue.NEED_SIDE_VIEW)
                val bend=a(hip,knee,ankle)?:return reject(PoseIssue.MISSING_JOINTS)
                if(bend !in 40.0..145.0)return reject(PoseIssue.NEED_SIDE_VIEW)
                joint=a(shoulder,hip,knee)?:return reject(PoseIssue.MISSING_JOINTS)
            }
            else->{
                val dx=abs(p(ankle).first-p(shoulder).first);val dy=abs(p(ankle).second-p(shoulder).second)
                if(dx<o.width*.18||dy>dx*.85||body<110)return reject(PoseIssue.NEED_SIDE_VIEW)
                joint=a(shoulder,elbow,wrist)?:return reject(PoseIssue.MISSING_JOINTS)
                if(exercise=="plank")qualified=body>=155&&joint in 60.0..120.0&&(a(hip,knee,ankle)?:0.0)>=150
            }
        }
        return PoseInspection(MotionFeatures(joint,body,side,confidence(required)>=.8f,holdQualified=qualified))
    }
}
