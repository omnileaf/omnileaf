package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.OutputStream

private class ProviderAnswers(
    private val size: () -> Long?,
    private val stream: () -> InputStream?,
) : DocumentAccess {
    val changes = mutableListOf<String>()

    override fun size() = size.invoke()

    override fun openToRead() = stream()

    override fun openToWrite(): OutputStream? {
        changes += "write"
        return null
    }

    override fun delete() {
        changes += "delete"
    }
}

class ProviderDocumentTest {
    private val nothing = { ByteArray(0).inputStream() }
    private val something = { byteArrayOf(1, 2, 3).inputStream() }
    private val noSize = { null }
    private val offline: () -> Nothing = { throw FileNotFoundException("offline") }

    private fun contentOf(
        size: () -> Long?,
        stream: () -> InputStream?,
    ) = ProviderDocument(ProviderAnswers(size, stream)).content()

    @Test
    fun isEmptyOnlyWhenAReadReachesTheEndAtOnce() {
        assertEquals(PanelContent.NOTHING, contentOf({ 0 }, nothing))
        assertEquals(PanelContent.NOTHING, contentOf(noSize, nothing))
        assertEquals(PanelContent.NOTHING, contentOf(offline, nothing))
    }

    @Test
    fun holdsSomethingWhenEitherItsSizeOrAReadSaysSo() {
        assertEquals(PanelContent.SOMETHING, contentOf(noSize, something))
        assertEquals(PanelContent.SOMETHING, contentOf({ 0 }, something))
        assertEquals(PanelContent.SOMETHING, contentOf({ 3 }, offline))
        assertEquals(PanelContent.SOMETHING, contentOf({ 3 }, nothing))
    }

    @Test
    fun isUnknownWhenItCannotBeRead() {
        assertEquals(PanelContent.UNKNOWN, contentOf(noSize, offline))
        assertEquals(PanelContent.UNKNOWN, contentOf({ 0 }, offline))
        assertEquals(PanelContent.UNKNOWN, contentOf(noSize) { null })
        assertEquals(PanelContent.UNKNOWN, contentOf({ 0 }) { null })
    }

    @Test
    fun anExistingFileThatCannotBeReadIsNeverEmptiedOrDeleted() {
        val answers = ProviderAnswers(noSize, offline)
        val document = ProviderDocument(answers)
        val approved = SavePermission(isLive = { true })
        val taken = SavePermission(isLive = { false })

        val endings =
            listOf(
                document.picked(),
                savePanel(document, byteArrayOf(1), approved),
                savePanel(document, png = null, taken),
            )
        document.discard()

        assertEquals(List(endings.size) { PanelEnding.Failed }, endings)
        assertEquals(emptyList<String>(), answers.changes)
    }
}
