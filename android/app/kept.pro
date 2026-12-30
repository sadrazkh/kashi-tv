# What the last step of the build (R8) must leave as it is. It takes out what nothing calls, which is most of the libraries, and
# cannot see what is called by its name alone. So all that is Kashi's own, or of the parts built in, stays whole and keeps its names:
# the live TV's private ones (android/live, Inside.kt), what the shell user runs out of this APK (KeyShell, ScreenShell, WifiShell)…
-keep class ir.kashi.** { *; }
-keep class com.irnetfree.** { *; }
# …the VPN's cores, called by their names and calling back,
-keep class libv2ray.** { *; }
-keep class go.** { *; }
-keep class hev.** { *; }
# and the films' sound decoder, which the player looks for by its name.
-keep class androidx.media3.decoder.ffmpeg.** { *; }
# A fault is to be read as it was written.
-dontobfuscate
-keepattributes SourceFile,LineNumberTable,Signature,InnerClasses,EnclosingMethod,*Annotation*

# Named by the VPN's cores and by its TLS for other Androids than this one, and looked for with care there.
-dontwarn libv2ray.**
-dontwarn go.**
-dontwarn com.android.org.conscrypt.SSLParametersImpl
-dontwarn org.apache.harmony.xnet.provider.jsse.SSLParametersImpl
