pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "Kashi"
include(":app", ":irnetfree", ":standin")
// built by sound/fetch.sh
if (file("sound/src/main/jni/ffmpeg/android-libs").isDirectory) include(":sound")
