package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes

private const val MANY = 20

class PanelSharesTest {
    @get:Rule
    val temporary = TemporaryFolder()

    private var now = 90_000_000L
    private val revoked = mutableListOf<File>()
    private val root by lazy { File(temporary.root, "shares") }
    private val shares by lazy { PanelShares(root, { now }, ::revoke) }

    /** A link still points at its file as it is revoked, so nothing can take its place in between. */
    private fun revoke(file: File) {
        assertTrue(file.exists())
        revoked += file
    }

    private fun staged(content: String): File = (shares.stage(content.toByteArray()) as StagedShare.Ready).file

    private fun afterTheLifetime() {
        now += SHARE_LIFETIME.inWholeMilliseconds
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
        val wakeUps = mutableListOf<Duration>()

        shares.endInTime(wakeUps::add)
        assertEquals(listOf(SHARE_LIFETIME), wakeUps)
        afterTheLifetime()
        shares.endInTime(wakeUps::add)

        assertEquals(1, wakeUps.size)
        assertEquals(listOf(file), revoked)
        assertEquals(0, root.list()?.size)
    }

    @Test
    fun aLinkOpenedAfterItsTimeIsRefusedThoughNothingWasTidiedUp() {
        val file = staged("crop")
        val link = listOf("panels", requireNotNull(file.parentFile).name, file.name)
        assertEquals("crop", shares.whileShared(link) { file.readText() })
        afterTheLifetime()

        assertThrows(FileNotFoundException::class.java) { shares.whileShared(link) { file.readText() } }

        assertTrue(file.exists())
        assertTrue(revoked.isEmpty())
    }

    @Test
    fun aLinkToNoShareIsRefused() {
        staged("crop")

        assertThrows(FileNotFoundException::class.java) { shares.whileShared(listOf("panels", "..", "other")) { "read" } }
    }

    @Test
    fun aTimerThatFiresEarlyIsSetAgainForWhatIsLeft() {
        val first = staged("first crop")
        now += 1.minutes.inWholeMilliseconds
        val second = staged("second crop")
        val wakeUps = mutableListOf<Duration>()
        now += 3.minutes.inWholeMilliseconds

        repeat(2) {
            shares.endInTime(wakeUps::add)
            now += wakeUps.last().inWholeMilliseconds
        }
        shares.endInTime(wakeUps::add)

        assertEquals(listOf(1.minutes, 1.minutes), wakeUps)
        assertFalse(first.exists())
        assertFalse(second.exists())
    }

    @Test
    fun aShareFromBeforeThePhoneRestartedIsRemoved() {
        val file = staged("crop")
        now = 1_000

        shares.endInTime { throw AssertionError("nothing is left to end") }

        assertFalse(file.exists())
    }

    @Test
    fun saysWhenTooManySharesAreOpen() {
        val staged = (1..MANY).map { shares.stage(byteArrayOf(1)) }

        assertTrue(staged.first() is StagedShare.Ready)
        assertEquals(StagedShare.Refused(PanelEnding.TooManyShares), staged.last())
        afterTheLifetime()
        assertTrue(shares.stage(byteArrayOf(1)) is StagedShare.Ready)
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
