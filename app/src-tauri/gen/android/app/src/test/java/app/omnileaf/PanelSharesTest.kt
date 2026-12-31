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
private const val NAME = "Sample Series 03 Volume 2 p14.png"
private const val BOOK = "a book"

class PanelSharesTest {
    @get:Rule
    val temporary = TemporaryFolder()

    private var now = 90_000_000L
    private val revoked = mutableListOf<File>()
    private val root by lazy { File(temporary.root, "shares") }
    private val books by lazy { File(temporary.root, "books") }
    private val shares by lazy { sharesOfThisProcess() }

    private fun sharesOfThisProcess() = PanelShares(root, SharedBooks(books), { now }, ::revoke)

    /** A link still points at its file as it is revoked, so nothing can take its place in between. */
    private fun revoke(file: File) {
        assertTrue(file.exists())
        revoked += file
    }

    private fun staged(
        content: String,
        book: String = BOOK,
    ): File = (shares.stage(PanelBytes(content.toByteArray()), NAME, book) as StagedShare.Ready).file

    private fun linkTo(file: File): List<String> = listOf("panels", requireNotNull(file.parentFile).name, file.name)

    private fun read(
        file: File,
        isAppLocked: Boolean = false,
    ): String = shares.whileShared(linkTo(file), isAppLocked) { file.readText() }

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
        assertEquals(NAME, folder?.list()?.single())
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
        assertEquals("crop", read(file))
        afterTheLifetime()

        assertThrows(FileNotFoundException::class.java) { read(file) }

        assertTrue(file.exists())
        assertTrue(revoked.isEmpty())
    }

    @Test
    fun aLinkToNoShareIsRefused() {
        staged("crop")

        assertThrows(FileNotFoundException::class.java) {
            shares.whileShared(listOf("panels", "..", "other"), isAppLocked = false) { "read" }
        }
    }

    @Test
    fun endingEveryShareRevokesEachLinkBeforeItsFileGoes() {
        val open = listOf(staged("first crop"), staged("second crop"))

        shares.endAll()

        assertEquals(open.toSet(), revoked.toSet())
        assertEquals(open.size, revoked.size)
        assertEquals(0, root.list()?.size)
        open.forEach { file -> assertThrows(FileNotFoundException::class.java) { read(file) } }
    }

    @Test
    fun endingEveryShareWithNoneOpenDoesNothing() {
        shares.endAll()

        assertTrue(revoked.isEmpty())
        assertFalse(root.exists())
    }

    @Test
    fun aLinkIsRefusedWhileTheAppIsLockedThoughItsFileIsStillThere() {
        val file = staged("crop")

        assertThrows(FileNotFoundException::class.java) { read(file, isAppLocked = true) }

        assertTrue(file.exists())
    }

    @Test
    fun aShareIsReadWhileTheChosenAppIsUsedAndEndsOnceTheAppLocks() {
        val lock = LockState { now }
        val screen = LockedScreen()
        val lockNow = LockAfter.IMMEDIATELY
        lock.returned(screen, isOn = false, lockNow)
        val file = staged("crop")

        lock.openedOwnScreen()
        lock.left(screen, isStillInTheApp = false, isScreenOn = true)
        now += 1.minutes.inWholeMilliseconds
        assertEquals("crop", read(file, lock.isLocked(isOn = true, lockNow)))

        lock.returned(screen, isOn = true, lockNow)
        lock.left(screen, isStillInTheApp = false, isScreenOn = true)
        assertEquals("crop", read(file, lock.isLocked(isOn = true, LockAfter.ONE_MINUTE)))
        assertThrows(FileNotFoundException::class.java) { read(file, lock.isLocked(isOn = true, lockNow)) }
    }

    @Test
    fun sharesMadeAfterEveryShareEndedStillEndInTime() {
        staged("ended by the lock")
        shares.endAll()
        revoked.clear()
        val later = staged("shared after unlocking")
        val wakeUps = mutableListOf<Duration>()

        shares.endInTime(wakeUps::add)
        afterTheLifetime()
        shares.endInTime(wakeUps::add)

        assertEquals(listOf(SHARE_LIFETIME), wakeUps)
        assertEquals(listOf(later), revoked)
        assertFalse(later.exists())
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
    fun theNextProcessLearnsTheBookAndTheTimeLeftOfEachShareStillOpen() {
        staged("first crop", book = "first book")
        now += 1.minutes.inWholeMilliseconds
        staged("second crop", book = "second book")
        now += 1.minutes.inWholeMilliseconds

        val leftOver = sharesOfThisProcess().leftOver()

        assertEquals(setOf(LeftOverShare("first book", 3.minutes), LeftOverShare("second book", 4.minutes)), leftOver.toSet())
        assertEquals(2, leftOver.size)
    }

    @Test
    fun anEndedShareIsNotLeftOver() {
        staged("crop")
        afterTheLifetime()

        assertEquals(emptyList<LeftOverShare>(), shares.leftOver())
    }

    @Test
    fun aShareWhoseBookIsNotKnownIsLeftOverWithoutOne() {
        staged("crop")
        books.deleteRecursively()

        assertEquals(listOf(LeftOverShare(book = null, SHARE_LIFETIME)), shares.leftOver())
    }

    @Test
    fun aBookIsForgottenAsItsShareEnds() {
        val removed = staged("removed")
        shares.remove(removed)
        val onceRemoved = booksKept()
        staged("ended by the lock")
        val whileShared = booksKept()
        shares.endAll()
        val onceLocked = booksKept()
        staged("ended in time")
        afterTheLifetime()
        shares.endInTime { }

        assertEquals(listOf(0, 1, 0, 0), listOf(onceRemoved, whileShared, onceLocked, booksKept()))
    }

    @Test
    fun aBookWhoseShareIsGoneIsForgotten() {
        staged("crop")
        root.deleteRecursively()

        shares.endInTime { }

        assertEquals(0, booksKept())
    }

    @Test
    fun noLinkCanReachTheBookOfAShare() {
        val file = staged("crop")

        val besideThePicture = requireNotNull(file.parentFile).list().orEmpty().toList()

        assertEquals(1, booksKept())
        assertEquals(listOf(NAME), besideThePicture)
        assertFalse(books.startsWith(root))
        assertFalse(linkTo(file).any { BOOK in it })
    }

    @Test
    fun aShareWhoseBookCannotBeKeptIsRefused() {
        books.writeText("a file where the folder should be")

        val refused = shares.stage(PanelBytes(byteArrayOf(1)), NAME, BOOK)

        assertEquals(StagedShare.Refused(PanelEnding.Failed), refused)
        assertEquals(0, root.list().orEmpty().size)
    }

    private fun booksKept(): Int = books.list().orEmpty().size

    @Test
    fun saysWhenTooManySharesAreOpen() {
        val staged = (1..MANY).map { shares.stage(PanelBytes(byteArrayOf(1)), NAME, BOOK) }

        assertTrue(staged.first() is StagedShare.Ready)
        assertEquals(StagedShare.Refused(PanelEnding.TooManyShares), staged.last())
        afterTheLifetime()
        assertTrue(shares.stage(PanelBytes(byteArrayOf(1)), NAME, BOOK) is StagedShare.Ready)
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
