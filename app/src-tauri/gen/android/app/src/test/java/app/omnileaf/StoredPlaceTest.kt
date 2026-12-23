package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

class StoredPlaceTest {
    @Test
    fun `finds the folder and the name of a file in the device's storage`() {
        assertEquals(
            StoredPlace("primary:Documents/Comics", "copy.omnileaf-backup"),
            storedPlace(EXTERNAL_STORAGE, "primary:Documents/Comics/copy.omnileaf-backup"),
        )
        assertEquals(StoredPlace("1234-5678:", "copy"), storedPlace(EXTERNAL_STORAGE, "1234-5678:copy"))
        assertEquals(StoredPlace("primary:copy", "copy"), storedPlace(EXTERNAL_STORAGE, "primary:copy/copy"))
    }

    @Test
    fun `finds no place in another provider or for a whole volume`() {
        assertEquals(null, storedPlace("com.example.documents", "primary:Documents/copy"))
        assertEquals(null, storedPlace(null, "primary:Documents/copy"))
        assertEquals(null, storedPlace(EXTERNAL_STORAGE, "primary:"))
        assertEquals(null, storedPlace(EXTERNAL_STORAGE, null))
    }

    @Test
    fun `lies in a given folder only when that folder or one inside it holds the file`() {
        val place = StoredPlace("primary:Documents/Comics", "copy")

        assertEquals(true, place.isIn("primary:Documents/Comics"))
        assertEquals(true, place.isIn("primary:Documents"))
        assertEquals(true, place.isIn("primary:"))
        assertEquals(false, place.isIn("primary:Documents/Com"))
        assertEquals(false, place.isIn("primary:Documents/Comics/Backups"))
        assertEquals(false, place.isIn("1234-5678:"))
    }

    @Test
    fun `names a backup beside another before the extension`() {
        assertEquals("copy-new.omnileaf-backup", nameBeside("copy.omnileaf-backup"))
        assertEquals("copy-new", nameBeside("copy"))
    }
}
