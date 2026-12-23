package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.UUID

private const val MANY = 20

class PanelSharesTest {
    @get:Rule
    val temporary = TemporaryFolder()

    private var now = System.currentTimeMillis()
    private val revoked = mutableListOf<File>()
    private val root by lazy { File(temporary.root, "shares") }
    private val shares by lazy { PanelShares(root, { now }, revoked::add) }

    private fun staged(content: String): File = requireNotNull(shares.stage(content.toByteArray()))

    private fun afterTheLifetime() {
        now = System.currentTimeMillis() + SHARE_LIFETIME.inWholeMilliseconds
    }

    @Test
    fun aLateReadOfOneShareNeverSeesALaterShare() {
        val first = staged("first crop")
        val second = staged("second crop")

        assertNotEquals(first.path, second.path)
        assertArrayEquals("first crop".toByteArray(), first.readBytes())

        shares.remove(first)
        val third = staged("third crop")

        assertFalse(first.exists())
        assertNotEquals(first.path, third.path)
        assertArrayEquals("second crop".toByteArray(), second.readBytes())
    }

    @Test
    fun aShareIsKeptInAFolderNobodyCanGuess() {
        val folder = staged("crop").parentFile

        assertEquals(root, folder?.parentFile)
        assertEquals(4, UUID.fromString(folder?.name).version())
    }

    @Test
    fun aShareIsRevokedAndDeletedOnceItsTimeIsUp() {
        val file = staged("crop")

        val left = shares.prune()
        assertTrue(left.getValue(file) <= SHARE_LIFETIME)
        afterTheLifetime()

        assertTrue(shares.prune().isEmpty())
        assertEquals(listOf(file), revoked)
        assertEquals(0, root.list()?.size)
    }

    @Test
    fun staysWithinAFewOpenShares() {
        val opened = (1..MANY).mapNotNull { shares.stage(byteArrayOf(1)) }

        assertTrue(opened.size < MANY)
        assertNull(shares.stage(byteArrayOf(1)))
        afterTheLifetime()
        assertNotNull(shares.stage(byteArrayOf(1)))
    }

    @Test
    fun aQueuedShareOpensNoSheetOnceThePreviewIsTakenBack() {
        val file = staged("crop")
        var opened = 0

        val ending =
            sharePanel(file, mayLeave = { false }, shares) {
                opened++
                true
            }

        assertEquals(PanelEnding.Expired, ending)
        assertEquals(0, opened)
        assertFalse(file.exists())
        assertEquals(listOf(file), revoked)
    }

    @Test
    fun keepsTheFileOnlyWhileASheetIsOpen() {
        val shared = staged("shared")
        val failed = staged("failed")

        val endings =
            listOf(
                sharePanel(shared, { true }, shares) { true },
                sharePanel(failed, { true }, shares) { false },
            )

        assertEquals(listOf(PanelEnding.Shared, PanelEnding.Failed), endings)
        assertTrue(shared.exists())
        assertFalse(failed.exists())
    }
}
