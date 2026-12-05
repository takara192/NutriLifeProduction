import java.net.URI
import groovy.json.JsonSlurper

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    alias(libs.plugins.navigation.safeargs)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.room)
    id("kotlin-parcelize")
}

val memberCApiUrl = providers.gradleProperty("NUTRIMATE_API_BASE_URL")
    .orElse("https://api.example.com/").get()
val memberCApiUri = URI(memberCApiUrl)
val productUrl = providers.gradleProperty("NUTRIMATE_PRODUCT_URL").orNull
if (productUrl != null) {
    val uri = URI(productUrl)
    require(uri.host != null && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null
        && uri.rawPath in listOf("", "/") && (uri.scheme == "https" ||
        uri.scheme == "http" && uri.host in listOf("localhost", "127.0.0.1", "10.0.2.2"))) {
        "NUTRIMATE_PRODUCT_URL must be an HTTPS origin, or an HTTP loopback/emulator development origin."
    }
}
require(memberCApiUri.scheme == "https" && !memberCApiUri.host.isNullOrBlank()
    && memberCApiUri.rawUserInfo == null && memberCApiUri.rawQuery == null
    && memberCApiUri.rawFragment == null && memberCApiUri.rawPath == "/") {
    "NUTRIMATE_API_BASE_URL must be an HTTPS origin ending in /, without credentials, query or fragment."
}

val firebaseResources = providers.gradleProperty("NUTRIMATE_FIREBASE_CONFIG").orNull?.let { path ->
    val config = JsonSlurper().parse(file(path)) as Map<*, *>
    val project = config["project_info"] as Map<*, *>
    val client = (config["client"] as List<*>).map { it as Map<*, *> }.singleOrNull { entry ->
        val info = entry["client_info"] as? Map<*, *>
        (info?.get("android_client_info") as? Map<*, *>)?.get("package_name") == "com.winnix.base"
    } ?: error("Firebase configuration must contain exactly one Android client for com.winnix.base.")
    val info = client["client_info"] as Map<*, *>
    val apiKey = ((client["api_key"] as? List<*>)?.firstOrNull() as? Map<*, *>)?.get("current_key")
    mapOf("google_app_id" to info["mobilesdk_app_id"], "google_api_key" to apiKey,
        "gcm_defaultSenderId" to project["project_number"], "project_id" to project["project_id"]).mapValues { (_, value) ->
        require(value is String && value.matches(Regex("[A-Za-z0-9_:\u002d]+"))) { "Firebase configuration is incomplete or invalid." }
        value
    }
}.orEmpty()

val workoutAnalyzerAssets = layout.buildDirectory.dir("generated/workoutAnalyzerAssets")
val copyWorkoutAnalyzer by tasks.registering(Copy::class) {
    from(rootProject.file("../frontend/web/src/workout-pose.mjs"))
    into(workoutAnalyzerAssets)
}
tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(copyWorkoutAnalyzer) }

android {
    namespace = "com.winnix.base"
    compileSdk = 37
    flavorDimensions += "healthSupport"
    productFlavors {
        create("core") { dimension="healthSupport";minSdk=24 }
        create("full") { dimension="healthSupport";minSdk=26 }
    }

    defaultConfig {
        applicationId = "com.winnix.base"
        minSdk = 24
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "BASE_URL", "\"${productUrl?.trimEnd('/')?.plus("/") ?: memberCApiUrl}\"")
        buildConfigField("String", "PRODUCT_URL", "\"${productUrl.orEmpty()}\"")
        firebaseResources.forEach { (name, value) -> resValue("string", name, value) }
    }

    buildTypes {
        debug {
            buildConfigField("String", "BASE_URL", "\"${productUrl?.trimEnd('/')?.plus("/") ?: "http://10.0.2.2:5173/"}\"")
            buildConfigField("String", "PRODUCT_URL", "\"${productUrl ?: "http://10.0.2.2:5173/"}\"")
            buildConfigField("boolean", "ENABLE_LOG", "true")
            // Debug-only switch between the fake and the real remote data sources; see src/debug.
            buildConfigField("boolean", "USE_FAKE_DATA", "true")
        }
        release {
            isShrinkResources = true
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            buildConfigField("boolean", "ENABLE_LOG", "false")
        }
        // Release behaviour without R8, so it builds fast; logs stay on for testing.
        create("staging") {
            initWith(getByName("release"))
            isShrinkResources = false
            isMinifyEnabled = false
            isDebuggable = false
            matchingFallbacks += "release"
            buildConfigField("boolean", "ENABLE_LOG", "true")
        }
    }
    sourceSets {
        getByName("main").assets.srcDir(workoutAnalyzerAssets.get().asFile)
        // Staging and release share the real data source bindings; only debug sees the fake ones.
        getByName("staging").kotlin.srcDir("src/prod/java")
        getByName("release").kotlin.srcDir("src/prod/java")
    }
    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }
    buildFeatures {
        viewBinding = true
        buildConfig = true
        resValues = firebaseResources.isNotEmpty()
    }
    room {
        schemaDirectory("$projectDir/schemas")
    }
}

dependencies {
    implementation("com.google.firebase:firebase-messaging:25.0.2")
    add("fullImplementation",libs.health.connect)
    implementation(libs.camerax.camera2)
    implementation(libs.camerax.lifecycle)
    implementation(libs.camerax.view)
    implementation(libs.mediapipe.vision)
    coreLibraryDesugaring(libs.desugar.jdk)
    // Android Core
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.material)
    implementation(libs.androidx.constraintlayout)
    implementation(libs.androidx.recyclerview)
    implementation(libs.androidx.work.runtime.ktx)

    // Dagger Hilt
    implementation(libs.hilt.android)
    ksp(libs.hilt.android.compiler)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)

    // Retrofit + OkHttp + Serialization
    implementation(libs.retrofit)
    implementation(libs.retrofit.converter.kotlinx.serialization)
    implementation(libs.okhttp.logging.interceptor)
    implementation(libs.kotlinx.serialization.json)

    // Navigation component
    implementation(libs.androidx.navigation.fragment.ktx)
    implementation(libs.androidx.navigation.ui.ktx)

    // Lifecycle + Coroutines
    implementation(libs.androidx.lifecycle.viewmodel.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.kotlinx.coroutines.android)

    // Room
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    // Datastore
    implementation(libs.androidx.datastore.preferences)

    // View
    implementation(libs.sdp.android)
    implementation(libs.ssp.android)
    implementation(libs.lottie)

    // Logging
    implementation(libs.timber)

    // Loading Image
    implementation(libs.coil)
    implementation(libs.coil.network.okhttp)

    // Test
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.turbine)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.espresso.core)
}
