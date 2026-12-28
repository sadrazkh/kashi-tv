// The live TV (kashi-live) as a library, as :irnetfree is: its sources are read straight from the live/
// submodule and never edited here. A newer one is a newer submodule commit (docs/parts.md).
// Ours are the manifest (a process of its own, and no second launcher icon) and src/main/java: what the phones ask of it.
plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

val liveMain = rootProject.file("../live/app/src/main")
require(liveMain.resolve("AndroidManifest.xml").exists()) {
    "live/ is empty: run `git submodule update --init` first"
}

android {
    namespace = "ir.kashi.live"            // its code names ir.kashi.live.R
    compileSdk = 35                        // its RecordService overrides what Android 15 brought
    defaultConfig {
        minSdk = 26
        resValue("string", "mirror_url", "disabled")      // as in its own build: no server of its own
        // its tag, for its own settings page: BuildConfig is not there in a library, and the package's version is Kashi's
        resValue("string", "live_version", rootProject.file("../parts.properties").readLines().first { it.startsWith("live=") }.substringAfter("=v"))
    }

    sourceSets["main"].apply {
        java.srcDirs(liveMain.resolve("java"))
        res.srcDirs(liveMain.resolve("res"))
        assets.srcDirs(liveMain.resolve("assets"))
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.isReturnDefaultValues = true }
    lint { abortOnError = false }
}

// One player in the APK: the version is Kashi's own (android/app/build.gradle.kts), older than the one
// kashi-live is built with by itself.
dependencies {
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.4.1")
    implementation("androidx.media3:media3-exoplayer-dash:1.4.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
