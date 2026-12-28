// Not part of Kashi: an app with a sign-in page, a film and a home screen of its own, for the test on a real Android (tests/device.js). Never published.
plugins { id("com.android.application") }

android {
    namespace = "ir.kashi.standin"
    compileSdk = 34
    defaultConfig { minSdk = 26; targetSdk = 34 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
