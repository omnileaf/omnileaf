package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Test

private const val EXTERNAL_STORAGE = "com.android.externalstorage.documents"

class PickerStartTest {
    @Test
    fun `starts a plain pick in the phone's Documents folder`() {
        assertEquals(DocumentAddress(EXTERNAL_STORAGE, "primary:Documents"), pickerStart(lost = null))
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
}
