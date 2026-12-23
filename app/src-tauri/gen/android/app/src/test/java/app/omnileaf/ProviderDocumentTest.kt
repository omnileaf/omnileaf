package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.OutputStream

private class ProviderAnswers(
    private val listed: () -> Long? = { null },
    private val file: () -> Long? = { null },
    private val stream: () -> InputStream?,
) : DocumentAccess {
    val changes = mutableListOf<String>()

    override fun listedSize() = listed()

    override fun fileSize() = file()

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
    private val offline: () -> Nothing = { throw FileNotFoundException("offline") }

    private fun contentOf(answers: ProviderAnswers) = ProviderDocument(answers).content()

    @Test
    fun isEmptyOnlyWhenItsSizeSaysSoAndAReadAgrees() {
        assertEquals(PanelContent.NOTHING, contentOf(ProviderAnswers(listed = { 0 }, stream = nothing)))
        assertEquals(PanelContent.NOTHING, contentOf(ProviderAnswers(file = { 0 }, stream = nothing)))
        assertEquals(PanelContent.NOTHING, contentOf(ProviderAnswers(listed = offline, file = { 0 }, stream = nothing)))
    }

    @Test
    fun holdsSomethingWhenASizeOrAReadSaysSo() {
        assertEquals(PanelContent.SOMETHING, contentOf(ProviderAnswers(stream = something)))
        assertEquals(PanelContent.SOMETHING, contentOf(ProviderAnswers(listed = { 0 }, stream = something)))
        assertEquals(PanelContent.SOMETHING, contentOf(ProviderAnswers(listed = { 3 }, stream = offline)))
        assertEquals(PanelContent.SOMETHING, contentOf(ProviderAnswers(listed = { 0 }, file = { 3 }, stream = nothing)))
    }

    @Test
    fun isUnknownWhenItCannotBeRead() {
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(stream = offline)))
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(listed = { 0 }, stream = offline)))
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(stream = { null })))
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(listed = { 0 }, stream = { null })))
    }

    @Test
    fun isUnknownWhenAPipeEndsAtOnceAndNoSizeIsKnown() {
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(stream = nothing)))
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(listed = offline, file = offline, stream = nothing)))
    }

    @Test
    fun aNegativeListedSizeSaysNothingAboutADocument() {
        assertEquals(PanelContent.UNKNOWN, contentOf(ProviderAnswers(listed = { -1 }, stream = nothing)))
        assertEquals(PanelContent.NOTHING, contentOf(ProviderAnswers(listed = { -1 }, file = { 0 }, stream = nothing)))
    }

    @Test
    fun anExistingFileThatCannotBeToldFromAnEmptyOneIsNeverEmptiedOrDeleted() {
        for (stream in listOf(offline, nothing)) {
            val answers = ProviderAnswers(stream = stream)
            val document = ProviderDocument(answers)
            val taken = SavePermission(isLive = { false })

            val endings =
                listOf(
                    document.picked(),
                    savePanel(document, byteArrayOf(1), SavePermission(isLive = { true })),
                    savePanel(document, png = null, taken),
                )
            document.discard()

            assertEquals(List(endings.size) { PanelEnding.PlaceRefused }, endings)
            assertEquals(emptyList<String>(), answers.changes)
        }
    }
}
