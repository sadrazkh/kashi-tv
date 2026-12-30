pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "Kashi"
include(":app", ":irnetfree", ":live", ":standin")
// Kashi Film: a closed repository, not there for everybody (docs/parts.md)
if (file("../film/android/app/src/main/AndroidManifest.xml").isFile) include(":film")
// built by sound/fetch.sh
if (file("sound/src/built").isFile) include(":sound")
