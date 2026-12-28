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

android {
    namespace = "vn.khungvang.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "vn.khungvang.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release { isMinifyEnabled = false }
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
