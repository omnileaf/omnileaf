import org.gradle.api.services.BuildService
import org.gradle.api.services.BuildServiceParameters

/** Detekt's embedded Kotlin compiler fails to initialise when two detekt tasks start at once in one Gradle daemon. */
abstract class OneDetektAtATime : BuildService<BuildServiceParameters.None>
