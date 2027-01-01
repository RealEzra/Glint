# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Keep WebView JS bridge methods
-keepclassmembers class com.ezra.glint.GlintMediaBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Shizuku UserService & AIDL interfaces (instantiated via reflection by Shizuku)
-keep class com.ezra.glint.ShizukuShellService { *; }
-keep class com.ezra.glint.IShizukuShellService { *; }
-keep class com.ezra.glint.IShizukuShellService$** { *; }
-keep class rikka.shizuku.** { *; }

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile