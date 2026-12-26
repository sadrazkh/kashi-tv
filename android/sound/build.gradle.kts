// The film player's sound decoder. Its sources and FFmpeg come by fetch.sh; without them Kashi is built
// without this, and plays only the sound the box or the TV can decode.
plugins { id("com.android.library") }

android {
    namespace = "androidx.media3.decoder.ffmpeg"
    compileSdk = 34
    defaultConfig {
        minSdk = 26
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86") }
    }
    // the one FFmpeg was built with
    System.getenv("ANDROID_NDK_PATH")?.takeIf { it.isNotBlank() }?.let { ndk ->
        ndkPath = ndk
        ndkVersion = file("$ndk/source.properties").readLines().first { it.startsWith("Pkg.Revision") }.substringAfter('=').trim()
    }
    externalNativeBuild { cmake { path = file("src/main/jni/CMakeLists.txt"); version = "3.22.1+" } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint { abortOnError = false }
}

dependencies {
    implementation("androidx.media3:media3-decoder:1.4.1")
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.annotation:annotation:1.6.0")
    compileOnly("org.checkerframework:checker-qual:3.13.0")
    compileOnly("org.jetbrains.kotlin:kotlin-annotations-jvm:1.9.0")
}
