package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.InputStream

private class OpenedAnswers(
    override val isRegularFile: Boolean = true,
    private val onEmpty: () -> Unit = {},
) : OpenedDocument {
    var changes = mutableListOf<String>()

    override fun empty() {
        changes += "empty"
        onEmpty()
    }

    override fun output() = ByteArrayOutputStream()

    override fun close() {
        changes += "close"
    }
}

private class ProviderAnswers(
    private val listed: () -> Long? = { null },
    private val file: () -> Long? = { null },
    private val written: OpenedAnswers? = null,
    private val replaced: OpenedAnswers? = null,
    private val onOpen: () -> Unit = {},
    private val stream: () -> InputStream?,
) : DocumentAccess {
    val changes = mutableListOf<String>()

    override fun listedSize() = listed()

    override fun fileSize() = file()

    override fun openToRead() = stream()

    override val id = "answers"

    override fun openToWrite() = opened("write", written)

    override fun openToReplace() = opened("replace", replaced)

    private fun opened(
        change: String,
        document: OpenedAnswers?,
    ): OpenedDocument? {
        changes += change
        onOpen()
        return document?.also { it.changes = changes }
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
        assertEquals(DocumentContent.NOTHING, contentOf(ProviderAnswers(listed = { 0 }, stream = nothing)))
        assertEquals(DocumentContent.NOTHING, contentOf(ProviderAnswers(file = { 0 }, stream = nothing)))
        assertEquals(DocumentContent.NOTHING, contentOf(ProviderAnswers(listed = offline, file = { 0 }, stream = nothing)))
    }

    @Test
    fun holdsSomethingWhenASizeOrAReadSaysSo() {
        assertEquals(DocumentContent.SOMETHING, contentOf(ProviderAnswers(stream = something)))
        assertEquals(DocumentContent.SOMETHING, contentOf(ProviderAnswers(listed = { 0 }, stream = something)))
        assertEquals(DocumentContent.SOMETHING, contentOf(ProviderAnswers(listed = { 3 }, stream = offline)))
        assertEquals(DocumentContent.SOMETHING, contentOf(ProviderAnswers(listed = { 0 }, file = { 3 }, stream = nothing)))
    }

    @Test
    fun isUnknownWhenItCannotBeRead() {
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(stream = offline)))
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(listed = { 0 }, stream = offline)))
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(stream = { null })))
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(listed = { 0 }, stream = { null })))
    }

    @Test
    fun isUnknownWhenAPipeEndsAtOnceAndNoSizeIsKnown() {
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(stream = nothing)))
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(listed = offline, file = offline, stream = nothing)))
    }

    @Test
    fun hasASizeOnlyWhereItsProviderGivesOne() {
        fun sizeOf(answers: ProviderAnswers) = ProviderDocument(answers).size()

        assertEquals(3L, sizeOf(ProviderAnswers(listed = { 3 }, file = { 3 }, stream = something)))
        assertEquals(3L, sizeOf(ProviderAnswers(listed = offline, file = { 3 }, stream = something)))
        assertEquals(null, sizeOf(ProviderAnswers(listed = { 0 }, file = { 3 }, stream = something)))
        assertEquals(null, sizeOf(ProviderAnswers(listed = { -1 }, stream = something)))
        assertEquals(null, sizeOf(ProviderAnswers(stream = something)))
    }

    @Test
    fun aNegativeListedSizeSaysNothingAboutADocument() {
        assertEquals(DocumentContent.UNKNOWN, contentOf(ProviderAnswers(listed = { -1 }, stream = nothing)))
        assertEquals(DocumentContent.NOTHING, contentOf(ProviderAnswers(listed = { -1 }, file = { 0 }, stream = nothing)))
    }

    @Test
    fun anExistingFileThatCannotBeToldFromAnEmptyOneIsNeverEmptiedOrDeleted() {
        for (stream in listOf(offline, nothing)) {
            val answers = ProviderAnswers(stream = stream)
            val document = ProviderDocument(answers)
            val made = PickedPanel.Made(document)

            val ending = savePanel(made, PanelBytes(byteArrayOf(1)), SavePermission(isLive = { true }))
            made.discard()

            assertEquals(PickedPanel.Unknown, document.picked { true })
            assertEquals(PanelEnding.PlaceRefused, ending)
            assertEquals(emptyList<String>(), answers.changes)
        }
    }

    private fun changesToReplace(
        file: () -> Long?,
        written: OpenedAnswers,
        mayEmpty: Boolean = true,
    ): List<String> {
        val answers = ProviderAnswers(file = file, written = written, replaced = OpenedAnswers(), stream = something)
        ProviderDocument(answers).replace {
            answers.changes += "ask"
            mayEmpty
        }
        return answers.changes
    }

    @Test
    fun aFileIsOpenedWholeAndEmptiedOnlyOnceItMayBe() {
        assertEquals(listOf("write", "ask", "empty"), changesToReplace({ 3 }, OpenedAnswers()))
        assertEquals(listOf("write", "ask", "close"), changesToReplace({ 3 }, OpenedAnswers(), mayEmpty = false))
    }

    @Test
    fun aPipeOrAFileThatCannotBeCutIsEmptiedByItsProviderOnceItMayBe() {
        val uncut = OpenedAnswers(onEmpty = { throw FileNotFoundException("cannot be cut") })

        assertEquals(listOf("ask", "replace"), changesToReplace({ null }, OpenedAnswers()))
        assertEquals(listOf("ask"), changesToReplace({ null }, OpenedAnswers(), mayEmpty = false))
        assertEquals(listOf("write", "ask", "close", "replace"), changesToReplace({ 3 }, OpenedAnswers(isRegularFile = false)))
        assertEquals(listOf("write", "ask", "empty", "close", "replace"), changesToReplace({ 3 }, uncut))
    }

    @Test
    fun aFileEmptiedByOpeningItIsGoneThoughItsListingStillGivesTheOldSize() {
        var held = byteArrayOf(1, 2, 3)
        val answers =
            ProviderAnswers(
                listed = { 3 },
                file = { held.size.toLong() },
                written = OpenedAnswers(),
                onOpen = { held = ByteArray(0) },
                stream = { held.inputStream() },
            )

        val ending =
            savePanel(
                PickedPanel.Existing(ProviderDocument(answers)),
                PanelBytes(byteArrayOf(1)),
                SavePermission(isLive = { held.isNotEmpty() }),
            )

        assertEquals(PanelEnding.OldFileGone, ending)
    }
}
