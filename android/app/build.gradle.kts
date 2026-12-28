plugins {
    id("com.android.application")
}

// Chép toàn bộ app web (thư mục cha) vào assets/www lúc build — app chạy offline từ trong APK.
val webDir = rootProject.projectDir.parentFile
val webOut = layout.buildDirectory.dir("generated/web").get().asFile
val syncWeb by tasks.registering(Sync::class) {
    from(webDir) {
        include("index.html", "manifest.webmanifest", "css/**", "src/**", "vendor/**", "icons/**")
    }
    into(File(webOut, "www"))
}

// Số bản = số commit (tăng dần, giống nhau ở máy build nào cũng được) — app tự cập nhật so số này.
val kvCode: Int = (project.findProperty("kvCode") as String?)?.toIntOrNull() ?: try {
    providers.exec { commandLine("git", "-C", webDir.absolutePath, "rev-list", "--count", "HEAD") }
        .standardOutput.asText.get().trim().toInt()
} catch (e: Exception) { 1 }
// Link latest.json trên GitHub Releases (để trống = tắt tự cập nhật). Đặt ở gradle.properties: kvUpdateUrl=...
val kvUpdateUrl: String = (project.findProperty("kvUpdateUrl") as String?) ?: ""
val kvKey = rootProject.file("keystore/khungvang.jks")

android {
    namespace = "vn.khungvang.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "vn.khungvang.app"
        minSdk = 26
        targetSdk = 35
        versionCode = kvCode
        versionName = "1.0.$kvCode"
        buildConfigField("String", "UPDATE_URL", "\"$kvUpdateUrl\"")
        ndk { abiFilters += listOf("arm64-v8a") } // điện thoại 64-bit (gần như mọi máy từ 2017); bỏ x86/32-bit ⇒ APK nhỏ hơn ~40 MB
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        // một khoá cho mọi bản: bản cập nhật phải cùng chữ ký mới cài đè được. SAO LƯU android/keystore/!
        create("kv") {
            storeFile = kvKey
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        getByName("debug") { if (kvKey.exists()) signingConfig = signingConfigs.getByName("kv") }
        getByName("release") {
            isMinifyEnabled = false
            if (kvKey.exists()) signingConfig = signingConfigs.getByName("kv")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets {
        getByName("main") { assets.srcDir(webOut) }
    }

    androidResources {
        // Model .task/.tflite/.wasm để nguyên, không nén (đọc nhanh hơn)
        noCompress += listOf("task", "tflite", "wasm", "binarypb")
    }
}

tasks.named("preBuild") { dependsOn(syncWeb) }

dependencies {
    val camerax = "1.4.2"
    implementation("androidx.activity:activity:1.9.3")
    implementation("com.google.mlkit:segmentation-selfie:16.0.0-beta6") // tách nền gốc (model đóng trong APK)
    implementation("androidx.camera:camera-core:$camerax")
    implementation("androidx.camera:camera-camera2:$camerax")
    implementation("androidx.camera:camera-lifecycle:$camerax")
    implementation("androidx.camera:camera-view:$camerax")
    implementation("androidx.camera:camera-video:$camerax")
}
