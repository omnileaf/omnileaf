package app.omnileaf.folderaccess

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import kotlin.time.Duration.Companion.seconds

private const val SHELF = "app.shelf"
private const val ATTIC = "app.attic"

@OptIn(ExperimentalCoroutinesApi::class)
class DocumentHelpersTest {
    private class CountingHelper(
        private val dies: Boolean,
    ) : DocumentHelper {
        var served = 0
        override var hasEnded = false

        override suspend fun serve(
            document: Int,
            answers: Int,
            work: HelperWork,
        ) {
            if (dies) {
                hasEnded = true
                throw HelperEnded()
            }
            served += 1
        }

        override fun end() {
            hasEnded = true
        }
    }

    private val started = mutableListOf<CountingHelper>()

    private fun start(dies: Boolean = false) = CountingHelper(dies).also(started::add)

    @Test
    fun `keeps one helper for each app`() =
        runTest {
            val helpers = DocumentHelpers(backgroundScope) { start() }

            for (app in listOf(SHELF, SHELF, ATTIC)) helpers.serve(app, 1, 2)

            assertEquals(listOf(2, 1), started.map { it.served })
        }

    @Test
    fun `starts another helper when the one it had ended`() =
        runTest {
            val helpers = DocumentHelpers(backgroundScope) { start() }
            helpers.serve(SHELF, 1, 2)
            started.first().hasEnded = true

            helpers.serve(SHELF, 1, 2)

            assertEquals(listOf(1, 1), started.map { it.served })
        }

    @Test
    fun `asks a new helper once when one ends as it is asked`() =
        runTest {
            val helpers = DocumentHelpers(backgroundScope) { start(dies = started.isEmpty()) }

            helpers.serve(SHELF, 1, 2)

            assertEquals(listOf(0, 1), started.map { it.served })
        }

    @Test
    fun `gives up when the new helper ends too`() {
        assertThrows(HelperEnded::class.java) {
            runTest { DocumentHelpers(backgroundScope) { start(dies = true) }.serve(SHELF, 1, 2) }
        }
        assertEquals(2, started.size)
    }

    @Test
    fun `ends a dismissed helper after a rest`() =
        runTest {
            val helpers = DocumentHelpers(backgroundScope) { start() }
            helpers.serve(SHELF, 1, 2)

            helpers.dismiss(SHELF)
            advanceTimeBy(HELPER_REST - 1.seconds)
            assertEquals(false, started.single().hasEnded)
            advanceTimeBy(1.seconds)
            runCurrent()

            assertEquals(true, started.single().hasEnded)
        }

    @Test
    fun `keeps a dismissed helper that is asked again`() =
        runTest {
            val helpers = DocumentHelpers(backgroundScope) { start() }
            helpers.serve(SHELF, 1, 2)
            helpers.dismiss(SHELF)
            advanceTimeBy(HELPER_REST - 1.seconds)

            helpers.serve(SHELF, 1, 2)
            advanceTimeBy(HELPER_REST * 2)

            assertEquals(false, started.single().hasEnded)
        }

    @Test
    fun `ends a helper at once and starts another for the next document`() =
        runTest {
            val helpers = DocumentHelpers(backgroundScope) { start() }
            helpers.serve(SHELF, 1, 2)
            helpers.dismiss(SHELF)

            helpers.end(SHELF)
            assertEquals(true, started.single().hasEnded)
            helpers.serve(SHELF, 1, 2)
            advanceTimeBy(HELPER_REST * 2)
            helpers.serve(SHELF, 1, 2)

            assertEquals(listOf(true, false), started.map { it.hasEnded })
        }
}
