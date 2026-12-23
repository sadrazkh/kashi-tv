// IRNetFree as a library: its sources are read straight from the vpn/ submodule and never edited
// here. A newer VPN is a newer submodule commit. Only the manifest is ours (no second launcher icon).
plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

val vpnMain = rootProject.file("../vpn/android/app/src/main")
require(vpnMain.resolve("AndroidManifest.xml").exists()) {
    "vpn/ is empty: run `git submodule update --init` first"
}

android {
    namespace = "com.irnetfree.vpn"        // its code names com.irnetfree.vpn.R
    compileSdk = 34
    defaultConfig { minSdk = 26 }

    sourceSets["main"].apply {
        java.srcDirs(vpnMain.resolve("java"))
        res.srcDirs(vpnMain.resolve("res"))
        assets.srcDirs(vpnMain.resolve("assets"))
        jniLibs.srcDirs(vpnMain.resolve("jniLibs"))
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
    composeOptions { kotlinCompilerExtensionVersion = "1.5.14" }
    lint { abortOnError = false }
}

// Kept equal to vpn/android/app/build.gradle.kts. libv2ray.aar is not here: the code calls it by
// reflection, and a library cannot carry a local .aar — the app module adds it.
dependencies {
    api(platform("androidx.compose:compose-bom:2024.06.00"))
    api("androidx.core:core-ktx:1.13.1")
    api("androidx.activity:activity-compose:1.9.1")
    api("androidx.lifecycle:lifecycle-runtime-ktx:2.8.4")
    api("androidx.compose.ui:ui")
    api("androidx.compose.ui:ui-graphics")
    api("androidx.compose.foundation:foundation")
    api("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    api("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    api("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.conscrypt:conscrypt-android:2.7.0")
}
