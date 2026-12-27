# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
# The backup job's native entries are found by their JNI names, and the engine calls the Backups folder's methods by name.
-keepclasseswithmembernames,includedescriptorclasses class app.omnileaf.NativeBackup {
    native <methods>;
}
-keep interface app.omnileaf.BackupHomes { *; }
-keep class * implements app.omnileaf.BackupHomes { public *; }
# The approved panel previews are asked for by their JNI names.
-keepclasseswithmembernames,includedescriptorclasses class app.omnileaf.NativePanelPreviews {
    native <methods>;
}
# A scan's folder calls are handed over by their JNI name and answered by a method called by name.
-keep class app.omnileaf.folderaccess.FolderCalls { *; }
# The engine tells how the backup work goes by calling a method by name.
-keep class app.omnileaf.BackupWorkWatch { public void told(int, int, int[]); }
