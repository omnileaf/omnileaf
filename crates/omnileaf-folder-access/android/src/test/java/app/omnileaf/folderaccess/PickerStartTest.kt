package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Test

class PickerStartTest {
    @Test
    fun `starts a plain pick in the phone's Documents folder`() {
        assertEquals(DocumentAddress(EXTERNAL_STORAGE_AUTHORITY, "primary:Documents"), pickerStart(lost = null))
    }

    @Test
    fun `starts beside a lost folder when there is one`() {
        val lost = DocumentAddress("com.example.cloud", "primary:Books/Saga")

        assertEquals(DocumentAddress("com.example.cloud", "primary:Books"), pickerStart(lost))
    }

    @Test
    fun `starts at the folder that held a lost folder`() {
        assertEquals("primary:Books", parentDocumentId("primary:Books/Saga"))
    }

    @Test
    fun `starts at the volume when the lost folder sat at its top`() {
        assertEquals("primary:", parentDocumentId("primary:Saga"))
    }

    @Test
    fun `keeps a document id it cannot split`() {
        assertEquals("home", parentDocumentId("home"))
    }

    @Test
    fun `starts at an old place only when no lost folder is known, and in Documents when neither is`() {
        val lost = DocumentAddress(EXTERNAL_STORAGE_AUTHORITY, "primary:Books/Saga")
        val oldPlace = DocumentAddress(EXTERNAL_STORAGE_AUTHORITY, "primary:Shelf")

        assertEquals("primary:Books", pickerStart(lost) { oldPlace }.documentId)
        assertEquals(oldPlace, pickerStart(lost = null) { oldPlace })
        assertEquals("primary:Documents", pickerStart(lost = null) { null }.documentId)
    }

    private fun volume(
        id: String,
        name: String?,
        vararg folders: String,
    ) = KnownVolume(id, name) { it in folders }

    private fun startOf(
        name: String,
        place: String,
        vararg volumes: KnownVolume,
    ): String? =
        oldPlaceStart(name, place, volumes.toList())?.let {
            assertEquals(EXTERNAL_STORAGE_AUTHORITY, it.authority)
            it.documentId
        }

    @Test
    fun `opens a folder of the phone's storage that is still there`() {
        val phone = volume("primary", "Internal shared storage", "Shelf", "Books", "Books/Shelf")

        assertEquals("primary:Shelf", startOf("Shelf", "Internal shared storage", phone))
        assertEquals("primary:Books/Shelf", startOf("Shelf", "Internal shared storage › Books", phone))
    }

    @Test
    fun `opens the nearest folder above one that is gone`() {
        val phone = volume("primary", "Internal shared storage", "Books")

        assertEquals("primary:Books", startOf("Shelf", "Internal shared storage › Books › Old", phone))
        assertEquals("primary:", startOf("Shelf", "Internal shared storage", phone))
    }

    @Test
    fun `finds the card by the name Android gives it`() {
        val phone = volume("primary", "Internal shared storage", "Shelf")
        val card = volume("1A2B-3C4D", "SD card", "Shelf")

        assertEquals("1A2B-3C4D:Shelf", startOf("Shelf", "SD card", phone, card))
    }

    @Test
    fun `tells two cards of one name apart by which holds the folder`() {
        val first = volume("1A2B-3C4D", "SD card", "Other")
        val second = volume("5E6F-7A8B", "SD card", "Shelf")

        assertEquals("5E6F-7A8B:Shelf", startOf("Shelf", "SD card", first, second))
    }

    @Test
    fun `knows the phone's storage by the name a place gives it when Android gave none`() {
        val phone = volume("primary", "Internal shared storage", "Shelf")

        assertEquals("primary:Shelf", startOf("Shelf", "Internal storage", phone))
    }

    @Test
    fun `works out no place on a volume this phone lacks, in another app or from a label that is no path`() {
        val phone = volume("primary", "Internal shared storage", "Shelf")
        val nameless = volume("1A2B-3C4D", null, "Shelf")

        val places =
            listOf(
                startOf("Shelf", "SD card", phone, nameless),
                startOf("Shelf", "Cloud", phone),
                startOf("Shelf", "", phone, nameless),
                startOf("..", "Internal shared storage", phone),
                startOf("Shelf", "Internal shared storage › .. › Books", phone),
                startOf("Books/Shelf", "Internal shared storage", phone),
            )

        assertEquals(List(places.size) { null }, places)
    }
}
