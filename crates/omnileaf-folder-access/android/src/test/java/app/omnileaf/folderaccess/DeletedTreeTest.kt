package app.omnileaf.folderaccess

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val CARD = "1A2B-3C4D"

class DeletedTreeTest {
    private fun volume(
        id: String,
        vararg folders: String,
    ) = KnownVolume(id, name = null, lacks = { it !in folders }) { it in folders }

    private fun tree(documentId: String) = DocumentAddress(EXTERNAL_STORAGE_AUTHORITY, documentId)

    private val phone = volume("primary", "", "Documents", "Documents/Kept")
    private val card = volume(CARD, "", "Kept")

    @Test
    fun `a folder both its volume and its provider miss is deleted`() {
        val mounted = listOf(phone, card)

        assertTrue(isDeletedFrom(mounted, tree("primary:Documents/Saved")) { true })
        assertTrue(isDeletedFrom(mounted, tree("home:Saved")) { true })
        assertTrue(isDeletedFrom(mounted, tree("$CARD:Saved")) { true })
        assertTrue(isDeletedFrom(mounted, tree("${CARD.lowercase()}:Saved")) { true })
    }

    @Test
    fun `a folder on a card that is out, or not readable yet, is not deleted`() {
        assertFalse(isDeletedFrom(listOf(phone), tree("$CARD:Saved")) { true })
        assertFalse(isDeletedFrom(listOf(phone, volume(CARD)), tree("$CARD:Saved")) { true })
        assertFalse(isDeletedFrom(emptyList(), tree("primary:Saved")) { true })
    }

    @Test
    fun `a folder on a card that fails to answer for it is not deleted`() {
        val failing = KnownVolume(CARD, name = null, lacks = { false }) { it == "" }

        assertFalse(isDeletedFrom(listOf(phone, failing), tree("$CARD:Saved")) { true })
    }

    @Test
    fun `a folder that is there is not deleted while its provider has yet to find the card`() {
        assertFalse(isDeletedFrom(listOf(phone, card), tree("$CARD:Kept")) { true })
        assertFalse(isDeletedFrom(listOf(phone, card), tree("$CARD:")) { true })
        assertFalse(isDeletedFrom(listOf(phone, card), tree("home:Kept")) { true })
        assertFalse(isDeletedFrom(listOf(phone, card), tree("home:")) { true })
    }

    @Test
    fun `a folder its provider still finds is not deleted`() {
        assertFalse(isDeletedFrom(listOf(phone, card), tree("primary:Documents/Saved")) { false })
    }

    @Test
    fun `a provider that may only be offline is not asked`() {
        val cloud = DocumentAddress("com.example.cloud", "primary:Saved")

        assertFalse(isDeletedFrom(listOf(phone), cloud) { error("asked an offline provider") })
    }
}
