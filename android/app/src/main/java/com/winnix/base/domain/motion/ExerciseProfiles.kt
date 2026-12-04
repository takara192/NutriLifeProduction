package com.winnix.base.domain.motion

enum class CameraMeasurement { REPS, HOLD }
data class ExerciseProfile(val code: String,val name: String,val measurement: CameraMeasurement,val view: String,val version: String,val guidance: String,val top: Double=155.0,val lowerStart: Double=150.0,val bottom: Double=120.0,val depth: Double=100.0)
object ExerciseProfiles {
    val all=listOf(
        ExerciseProfile("squat","Squat",CameraMeasurement.REPS,"SIDE","squat-1","Đặt máy bên hông, thấy vai, hông, gối và cổ chân."),
        ExerciseProfile("push_up","Chống đẩy",CameraMeasurement.REPS,"SIDE","push-up-1","Đặt máy BÊN HÔNG nhìn ngang, thấy vai, khuỷu, cổ tay, hông và cổ chân. Chưa hỗ trợ góc đầu/chân hoặc quỳ gối.",bottom=110.0,depth=95.0),
        ExerciseProfile("plank","Plank",CameraMeasurement.HOLD,"SIDE","plank-1","Plank cẳng tay, đặt máy bên hông, thấy vai, khuỷu, cổ tay, hông và cổ chân. Chỉ cộng thời gian khi còn quan sát liên tục."),
        ExerciseProfile("jumping_jack","Jumping jack",CameraMeasurement.REPS,"FRONT","jumping-jack-1","Đặt máy CHÍNH DIỆN, thấy cả hai cổ tay và hai cổ chân. Bắt đầu với tay hạ và chân khép.",lowerStart=145.0,bottom=60.0,depth=40.0),
        ExerciseProfile("lunge","Lunge",CameraMeasurement.REPS,"SIDE","lunge-1","Đặt máy bên hông, thấy cả hai chân. Chọn một chân trước và giữ nguyên chân đó trong hiệp; đổi chân ở hiệp mới."),
        ExerciseProfile("glute_bridge","Nâng hông",CameraMeasurement.REPS,"SIDE","glute-bridge-1","Nằm ngửa co gối, đặt máy bên hông thấy vai, hông, gối và cổ chân. Bắt đầu ở tư thế hông hạ.",top=55.0,lowerStart=50.0,bottom=15.0,depth=15.0),
    )
    fun find(code: String)=all.first {it.code==code}
    fun supports(code: String)=all.any {it.code==code}
    fun ready(code: String,features: MotionFeatures)=when(code){
        "plank"->features.holdQualified
        "jumping_jack"->features.jointAngle<=25.0&&features.startReady
        "glute_bridge"->features.jointAngle<=125.0
        else->features.jointAngle>=find(code).top
    }
    fun counterValue(code: String,raw: Double)=if(code in listOf("jumping_jack","glute_bridge"))180.0-raw else raw
}
