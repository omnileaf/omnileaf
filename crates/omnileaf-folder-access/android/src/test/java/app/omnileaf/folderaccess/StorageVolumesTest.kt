package app.omnileaf.folderaccess

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val CARD = "1A2B-3C4D"

class StorageVolumesTest {
    private val phone = Volume(uuid = null, isPrimary = true, state = "mounted")
    private val card = Volume(uuid = CARD, isPrimary = false, state = "mounted")

    private fun volumeHolding(
        authority: String,
        documentId: String,
    ): String = volumeIdOf(DocumentAddress(authority, documentId))

    @Test
    fun `names the volume a tree of the external storage provider starts with`() {
        assertEquals("primary", volumeHolding(EXTERNAL_STORAGE_AUTHORITY, "primary:Documents/Comics"))
        assertEquals(CARD, volumeHolding(EXTERNAL_STORAGE_AUTHORITY, "$CARD:Comics"))
        assertEquals(CARD, volumeHolding(EXTERNAL_STORAGE_AUTHORITY, "$CARD:"))
    }

    @Test
    fun `places the documents root on the primary volume`() {
        assertEquals("primary", volumeHolding(EXTERNAL_STORAGE_AUTHORITY, "home:Comics"))
    }

    @Test
    fun `places the trees of the downloads and media providers on the primary volume`() {
        assertEquals("primary", volumeHolding("com.android.providers.downloads.documents", "msd:42"))
        assertEquals("primary", volumeHolding("com.android.providers.media.documents", "images_bucket:7"))
    }

    @Test
    fun `finds a mounted volume by its name in either case`() {
        val volumes = listOf(phone, card)

        assertTrue(volumes.isMounted("primary"))
        assertTrue(volumes.isMounted(CARD))
        assertTrue(volumes.isMounted(CARD.lowercase()))
    }

    @Test
    fun `counts a volume mounted for reading only as mounted`() {
        assertTrue(listOf(card.copy(state = "mounted_ro")).isMounted(CARD))
    }

    @Test
    fun `counts a volume missing from the list as not mounted`() {
        assertFalse(listOf(phone).isMounted(CARD))
        assertFalse(emptyList<Volume>().isMounted("primary"))
    }

    @Test
    fun `counts a listed volume in any other state as not mounted`() {
        for (state in listOf("unmounted", "ejecting", "removed", "bad_removal", "checking", "unknown")) {
            assertFalse(state, listOf(phone, card.copy(state = state)).isMounted(CARD))
        }
    }
}
