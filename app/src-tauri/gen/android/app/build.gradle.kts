import com.android.build.api.artifact.SingleArtifact
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("kotlin-lint")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

/** Wry generates `RustWebView` and `WryActivity` with deprecated WebView and back-press APIs, so deprecations stay warnings. */
val keepDeprecationsAsWarnings = "-Xwarning-level=DEPRECATION:warning"

val releaseKeystore: String? = System.getenv("ANDROID_KEYSTORE_PATH")

/** Crash reports name their functions from the native library's symbols, so a release keeps them. */
val everyNativeLibrary = "**/*.so"

val isBuiltWithUpdateCheck = providers.environmentVariable("OMNILEAF_UPDATE_CHECK").orNull == "on"

val isAppTestBuild = providers.environmentVariable("OMNILEAF_ANDROID_TEST_BUILD").orNull == "1"

if (isAppTestBuild) {
    layout.buildDirectory.set(rootProject.layout.buildDirectory.dir("e2e-app"))
}

android {
    compileSdk = 37
    namespace = "app.omnileaf"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        manifestPlaceholders["appLabel"] = "@string/app_name"
        manifestPlaceholders["activityLabel"] = "@string/main_activity_title"
        applicationId = "app.omnileaf"
        minSdk = 31
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
        buildConfigField("boolean", "UPDATE_CHECK", isBuiltWithUpdateCheck.toString())
    }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            signingConfig = signingConfigs.findByName("release")
                ?: signingConfigs.getByName("debug").takeIf { isAppTestBuild }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        buildConfig = true
    }
    lint {
        baseline = file("lint-baseline.xml")
    }
}

/** Tauri’s CLI rewrites an `applicationIdSuffix` line in the debug build type, so the test ID is set on the variant instead. */
androidComponents {
    onVariants { variant ->
        if (isAppTestBuild) {
            variant.applicationId.set("app.omnileaf.e2e")
            variant.manifestPlaceholders.put("appLabel", "Omnileaf Test")
            variant.manifestPlaceholders.put("activityLabel", "Omnileaf Test")
            variant.sources.manifests.addStaticManifestFile("src/appTest/AndroidManifest.xml")
            variant.sources.kotlin?.addStaticSourceDirectory("src/appTest/java")
            variant.sources.manifests.addStaticManifestFile("src/testCloud/AndroidManifest.xml")
            variant.sources.kotlin?.addStaticSourceDirectory("src/testCloud/java")
        }
    }

    onVariants(selector().withBuildType("release")) { variant ->
        variant.packaging.jniLibs.useLegacyPackaging.set(true)
        variant.packaging.jniLibs.keepDebugSymbols.add(everyNativeLibrary)
        if (isAppTestBuild) {
            variant.sources.manifests.addStaticManifestFile("src/releaseTest/AndroidManifest.xml")
        }
    }

    onVariants(selector().withFlavor("abi" to "universal")) { variant ->
        if (isAppTestBuild) {
            val variantName = variant.name.replaceFirstChar(Char::uppercase)
            val exportTestApk = tasks.register<Copy>("export${variantName}TestApk") {
                from(variant.artifacts.get(SingleArtifact.APK)) {
                    include("*.apk")
                    rename { "omnileaf-e2e.apk" }
                }
                into(rootProject.layout.buildDirectory.dir("test-apk"))
            }
            tasks.matching { it.name == "assemble$variantName" }.configureEach {
                finalizedBy(exportTestApk)
            }
        }
    }
}

detekt {
    source.from("src/testCloud/java")
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_17
        allWarningsAsErrors = true
        freeCompilerArgs.add(keepDeprecationsAsWarnings)
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.biometric)
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.core.ktx)
    implementation(libs.material)
    implementation(libs.androidx.lifecycle.process)
    testImplementation(libs.junit)
    testImplementation(libs.org.json)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.androidx.test.espresso.core)
}

apply(from = file("tauri.build.gradle.kts"))
