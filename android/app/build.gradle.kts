plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val vpnApp = rootProject.file("../vpn/android/app")

// The version is the release's tag without its "v" (build.yml). Its code is made of it, the VPN
// repository's rule: Android refuses an APK with a lower code than the installed one, and a counter
// would start again with a new repository. A beta and its release share a code: either installs over the other.
val appVersion = System.getenv("VERSION_NAME")?.takeIf { it.isNotBlank() } ?: "0.1.0"
val appVersionCode = Regex("""^(\d+)\.(\d{1,3})\.(\d{1,3})(-.+)?$""").find(appVersion)?.destructured
    ?.let { (major, minor, patch) -> major.toInt() * 1_000_000 + minor.toInt() * 1_000 + patch.toInt() }
    ?: throw GradleException("version \"$appVersion\" is not x.y.z or x.y.z-something")

// The tags of what is built in from other repositories, for the phones to show.
val parts = rootProject.file("../parts.properties").readLines().filter { '=' in it && !it.startsWith("#") }
    .associate { it.substringBefore('=').trim() to it.substringAfter('=').trim().removePrefix("v") }

// -Pabi=x86: the APK of the emulator test (tests/device.js), never published
val testAbi = providers.gradleProperty("abi").orNull

// The key every release is signed with. Without it the build signs with a debug key made on the spot,
// and Android then refuses the next release as an update.
val keyFile = System.getenv("ANDROID_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }

android {
    namespace = "ir.kashi.tv"
    compileSdk = 34

    defaultConfig {
        applicationId = "ir.kashi.tv"
        minSdk = 26
        targetSdk = 34
        versionCode = appVersionCode
        versionName = appVersion
        // A box without a clock battery wakes up in the past; no real date is before this one (VpnKeeper).
        buildConfigField("long", "BUILT_AT", "${System.currentTimeMillis() / 86_400_000L * 86_400_000L}L")
        buildConfigField("String", "VPN_VERSION", "\"${parts.getValue("vpn")}\"")
        buildConfigField("String", "LIVE_VERSION", "\"${parts.getValue("live")}\"")
        // empty: made without it
        buildConfigField("String", "FILM_VERSION", "\"${if (findProject(":film") != null) parts.getValue("film") else ""}\"")
    }

    // A 32-bit box takes the armeabi-v7a APK, which has no sing-box and no PattN (IRNetFree ships them for arm64 only).
    splits {
        abi {
            isEnable = true
            reset()
            if (testAbi != null) include(testAbi) else include("arm64-v8a", "armeabi-v7a")
            isUniversalApk = false
        }
    }

    // The phone's page is served from the APK: web/remote/… → assets/remote/…
    sourceSets["main"].assets.srcDirs(rootProject.file("../web"))

    if (keyFile != null) signingConfigs.create("release") {
        storeFile = file(keyFile)
        storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("ANDROID_KEY_ALIAS")
        keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
    }
    buildTypes {
        release {
            isMinifyEnabled = false                 // libv2ray is called by reflection
            signingConfig = signingConfigs.getByName(if (keyFile != null) "release" else "debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
    composeOptions { kotlinCompilerExtensionVersion = "1.5.14" }
    lint { abortOnError = false; checkReleaseBuilds = false }
    testOptions { unitTests.isReturnDefaultValues = true }
    androidResources { noCompress.add("dat") }
    packaging {
        resources { excludes += "/META-INF/{AL2.0,LGPL2.1}" }
        jniLibs {
            useLegacyPackaging = true               // the cores are executed from nativeLibraryDir
            if (testAbi == null) excludes += listOf("**/x86/**", "**/x86_64/**", "**/armeabi/**", "**/mips/**", "**/mips64/**", "**/riscv64/**")
        }
    }
}

dependencies {
    implementation(project(":irnetfree"))
    implementation(project(":live"))
    if (findProject(":film") != null) implementation(project(":film"))
    else logger.warn("film/ is empty: this APK is without Kashi Film")
    implementation("org.nanohttpd:nanohttpd:2.3.1")
    implementation("dev.mobile:dadb:1.2.10")       // ShellKeys
    // The film player. 1.4 is the last to be had with compileSdk 34. Its sound decoder (AC3, DTS…) is in :sound, once built.
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.4.1")
    implementation("androidx.media3:media3-ui:1.4.1")
    if (findProject(":sound") != null) implementation(project(":sound"))
    else logger.warn("sound/fetch.sh has not run: films with AC3 or DTS sound will be silent on many boxes")
    // The Xray core, fetched by vpn/android/scripts/fetch-libs.sh. Without it the app builds and the VPN cannot start.
    val libv2ray = vpnApp.resolve("libs/libv2ray.aar")
    if (libv2ray.exists()) implementation(files(libv2ray))
    else logger.warn("libv2ray.aar is missing: this APK's VPN will not start")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
