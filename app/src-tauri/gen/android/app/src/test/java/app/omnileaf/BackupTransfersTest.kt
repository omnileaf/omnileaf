package app.omnileaf

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val WAIT_SECONDS = 5L
private val SHORT_LIMIT: Duration = Duration.ofMillis(50)

class BackupTransfersTest {
    private val steps = TimedSteps()

    @Test
    fun `a copy into the cache in time is kept and one that finishes late is deleted`() {
        var discarded = 0
        assertEquals(
            BackupTransfer.Copied,
            timedCopy(steps, Duration.ofSeconds(WAIT_SECONDS), { BackupTransfer.Copied }, { discarded++ }),
        )
        assertEquals(0, discarded)

        val release = CountDownLatch(1)
        val deleted = CountDownLatch(1)
        val late =
            timedCopy(steps, SHORT_LIMIT, {
                release.await()
                BackupTransfer.Copied
            }) { deleted.countDown() }
        release.countDown()

        assertEquals(BackupTransfer.Failed, late)
        assertEquals(true, deleted.await(WAIT_SECONDS, TimeUnit.SECONDS))
    }

    @Test
    fun `a save that finishes late is reported failed and its kept document deleted`() {
        val release = CountDownLatch(1)
        val deleted = CountDownLatch(1)

        val late =
            timedSave(steps, SHORT_LIMIT, {
                release.await()
                BackupTransfer.Copied
            }) { deleted.countDown() }
        release.countDown()

        assertEquals(BackupTransfer.Failed, late)
        assertEquals(true, deleted.await(WAIT_SECONDS, TimeUnit.SECONDS))
    }

    @Test
    fun `a save that fails late deletes nothing more, since it deleted its own document`() {
        val release = CountDownLatch(1)
        val answered = CountDownLatch(1)
        var discarded = 0

        val late =
            timedSave(steps, SHORT_LIMIT, {
                release.await()
                answered.countDown()
                BackupTransfer.Failed
            }) { discarded++ }
        release.countDown()

        assertEquals(true, answered.await(WAIT_SECONDS, TimeUnit.SECONDS))
        Thread.sleep(SHORT_LIMIT.toMillis())
        assertEquals(BackupTransfer.Failed, late)
        assertEquals(0, discarded)
    }

    @Test
    fun `cancel and malformed success never open provider streams`() {
        assertEquals(PickedBackup.Cancelled, pickedBackup(false, true, null))
        assertEquals(PickedBackup.Failed, pickedBackup(true, false, null))
        assertEquals(PickedBackup.Failed, pickedBackup(true, false, "file"))
        assertEquals(PickedBackup.Ready, pickedBackup(true, false, "content"))
        assertEquals(PickedBackup.Failed, pickedBackup(false, false, "content"))
    }

    @Test
    fun `exactly the limit is copied and an oversized transfer never exceeds it`() {
        val source = byteArrayOf(1, 2, 3)
        val kept = ByteArrayOutputStream()
        assertEquals(BackupTransfer.Copied, transferBackup(3, { source.inputStream() }, { kept }))
        assertArrayEquals(source, kept.toByteArray())

        val rejected = ByteArrayOutputStream()
        assertEquals(BackupTransfer.TooLarge, transferBackup(2, { source.inputStream() }, { rejected }))
        assertEquals(0, rejected.size())
    }

    @Test
    fun `partial writes and close failures report failure`() {
        val partial =
            object : OutputStream() {
                var written = 0

                override fun write(value: Int) {
                    if (written == 1) throw IOException("provider details")
                    written++
                }
            }
        val brokenClose =
            object : ByteArrayOutputStream() {
                override fun close() = throw IOException("close failed")
            }
        assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1, 2).inputStream() }, { partial }))
        assertEquals(1, partial.written)
        assertEquals(BackupTransfer.Failed, transferBackup(3, { ByteArrayInputStream(byteArrayOf(1)) }, { brokenClose }))
    }

    @Test
    fun `missing or refused provider streams report failure`() {
        assertEquals(BackupTransfer.Failed, transferBackup(3, { null }, { ByteArrayOutputStream() }))
        assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1).inputStream() }, { null }))
        assertEquals(
            BackupTransfer.Failed,
            transferBackup(3, { throw SecurityException("provider details") }, { ByteArrayOutputStream() }),
        )
    }

    @Test
    fun `a provider throwing any runtime exception on read or write reports failure`() {
        val thrown = listOf(UnsupportedOperationException("provider"), NullPointerException("provider"), RuntimeException("provider"))
        for (exception in thrown) {
            assertEquals(BackupTransfer.Failed, transferBackup(3, { throw exception }, { ByteArrayOutputStream() }))
            assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1).inputStream() }, { throw exception }))
            val failingWrite =
                object : OutputStream() {
                    override fun write(value: Int) = throw exception
                }
            assertEquals(BackupTransfer.Failed, transferBackup(3, { byteArrayOf(1).inputStream() }, { failingWrite }))
        }
    }

    @Test
    fun `a saved copy is kept only once it reads back exactly`() {
        var discarded = 0
        val source = byteArrayOf(1, 2, 3)
        val written = ByteArrayOutputStream()

        val transfer =
            saveVerified(3, { source.inputStream() }, { written }, { written.toByteArray().inputStream() }, { discarded++ })

        assertEquals(BackupTransfer.Copied, transfer)
        assertArrayEquals(source, written.toByteArray())
        assertEquals(0, discarded)
    }

    @Test
    fun `a provider that cuts, pads or changes the copy fails it and the document is deleted`() {
        val source = byteArrayOf(1, 2, 3)
        val readBacks = listOf(byteArrayOf(1, 2), byteArrayOf(1, 2, 3, 4), byteArrayOf(1, 9, 3), byteArrayOf())
        for (readBack in readBacks) {
            var discarded = 0

            val transfer =
                saveVerified(3, { source.inputStream() }, { ByteArrayOutputStream() }, { readBack.inputStream() }, { discarded++ })

            assertEquals(BackupTransfer.Failed, transfer)
            assertEquals(1, discarded)
        }
    }

    @Test
    fun `a copy that never reads back is deleted`() {
        var discarded = 0
        val source = byteArrayOf(1, 2, 3)

        assertEquals(
            BackupTransfer.Failed,
            saveVerified(3, { source.inputStream() }, { ByteArrayOutputStream() }, { null }, { discarded++ }),
        )
        assertEquals(
            BackupTransfer.Failed,
            saveVerified(3, { source.inputStream() }, { ByteArrayOutputStream() }, { throw SecurityException("gone") }, { discarded++ }),
        )
        assertEquals(2, discarded)
    }

    @Test
    fun `the document the picker made is deleted even when it never opened for writing`() {
        var discarded = 0
        val source = byteArrayOf(1, 2, 3)
        val nothing: () -> java.io.InputStream? = { null }

        assertEquals(
            BackupTransfer.Failed,
            saveVerified(3, {
                source.inputStream()
            }, { throw SecurityException("refused") }, nothing, { discarded++ }),
        )
        assertEquals(BackupTransfer.Failed, saveVerified(3, { null }, { ByteArrayOutputStream() }, nothing, { discarded++ }))
        assertEquals(
            BackupTransfer.TooLarge,
            saveVerified(2, { source.inputStream() }, { ByteArrayOutputStream() }, nothing, { discarded++ }),
        )
        assertEquals(3, discarded)
    }

    @Test
    fun `a saved copy that runs out of memory reports failure and deletes the document`() {
        var discarded = 0
        val outOfMemory =
            object : OutputStream() {
                override fun write(value: Int) = throw OutOfMemoryError("provider")
            }

        val transfer = saveVerified(3, { byteArrayOf(1).inputStream() }, { outOfMemory }, { null }, { discarded++ })

        assertEquals(BackupTransfer.Failed, transfer)
        assertEquals(1, discarded)
    }

    @Test
    fun `names the device's storage and the folder a copy was saved in`() {
        val storage = "com.android.externalstorage.documents"

        assertEquals(
            SavedPlace("Internal storage", "Backups"),
            savedPlace(storage, "primary:Documents/Backups/omnileaf-2026-12-20-1402.omnileaf-backup", "External Storage"),
        )
        assertEquals(
            SavedPlace("Internal storage", null),
            savedPlace(storage, "primary:omnileaf-2026-12-20-1402.omnileaf-backup", "External Storage"),
        )
        assertEquals(SavedPlace("SD card", "Comics"), savedPlace(storage, "1234-5678:Comics/copy.omnileaf-backup", "SD card"))
    }

    @Test
    fun `names another provider by its label and a raw download by its folder`() {
        assertEquals(SavedPlace("Drive", null), savedPlace("com.google.android.apps.docs.storage", "acc=1;doc=encoded=abc", "Drive"))
        assertEquals(
            SavedPlace("Downloads", "Download"),
            savedPlace(
                "com.android.providers.downloads.documents",
                "raw:/storage/emulated/0/Download/copy.omnileaf-backup",
                "Downloads",
            ),
        )
        assertEquals(SavedPlace(null, null), savedPlace("com.example.documents", null, null))
    }
}
