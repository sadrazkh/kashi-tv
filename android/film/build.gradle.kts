// Kashi Film (kashi-vod) as a library, as :live is: its sources are read straight from the film/ submodule and never edited here.
// Its repository is closed. Where film/ is empty this module is not there at all (settings.gradle.kts), and Kashi is made without it.
// Ours are the manifest and Handed.kt.
plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

val filmMain = rootProject.file("../film/android/app/src/main")

android {
    namespace = "ir.kashi.vod"             // its code names ir.kashi.vod.R
    compileSdk = 35
    defaultConfig {
        minSdk = 26
        // no server of its own: this APK is for everybody, and the address comes from a phone (Handed.kt)
        resValue("string", "vod_server", "disabled")
        resValue("string", "vod_version", rootProject.file("../parts.properties").readLines().first { it.startsWith("film=") }.substringAfter("=v"))
    }

    sourceSets["main"].apply {
        java.srcDirs(filmMain.resolve("java"))
        res.srcDirs(filmMain.resolve("res"))
        assets.srcDirs(filmMain.resolve("assets"))
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    lint { abortOnError = false }
}

// One player in the APK: the version is Kashi's own (android/app/build.gradle.kts).
dependencies {
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.4.1")
}
