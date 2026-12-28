import com.android.build.api.dsl.CommonExtension
import io.gitlab.arturbosch.detekt.Detekt
import io.gitlab.arturbosch.detekt.DetektCreateBaselineTask

plugins {
    id("com.diffplug.spotless")
    id("io.gitlab.arturbosch.detekt")
}

val catalog = the<VersionCatalogsExtension>().named("libs")
val ktlintVersion = catalog.findVersion("ktlint").get().requiredVersion
val tauriGeneratedSources = "**/generated/**"

spotless {
    kotlin {
        target(
            fileTree("src") {
                include("**/*.kt")
                exclude(tauriGeneratedSources)
            },
        )
        ktlint(ktlintVersion).editorConfigOverride(mapOf("ktlint_code_style" to "ktlint_official"))
    }
}

detekt {
    toolVersion = catalog.findVersion("detekt").get().requiredVersion
    buildUponDefaultConfig = true
    config.setFrom(isolated.rootProject.projectDirectory.file("config/detekt/detekt.yml"))
}

val oneDetektAtATime =
    gradle.sharedServices.registerIfAbsent("oneDetektAtATime", OneDetektAtATime::class) {
        maxParallelUsages = 1
    }

tasks.withType<Detekt>().configureEach {
    exclude(tauriGeneratedSources)
    usesService(oneDetektAtATime)
}

tasks.withType<DetektCreateBaselineTask>().configureEach {
    usesService(oneDetektAtATime)
}

extensions.configure<CommonExtension> {
    lint.apply {
        warningsAsErrors = true
        abortOnError = true
        disable += setOf("AndroidGradlePluginVersion", "GradleDependency", "NewerVersionAvailable")
    }
}
