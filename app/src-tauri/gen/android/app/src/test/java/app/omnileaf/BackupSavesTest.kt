package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private const val PICKED = "backup"
private const val BESIDE = "backup-new"
private const val WAIT_SECONDS = 5L
private val LONG: Duration = Duration.ofSeconds(WAIT_SECONDS)
private val SHORT: Duration = Duration.ofMillis(100)

/** Long enough on a busy machine for a save to reach the step it is held at. */
private val UNTIL_HELD: Duration = Duration.ofSeconds(2)

private class StoredFile(
    @Volatile var bytes: ByteArray = ByteArray(0),
)

/** A folder whose documents are named by path, as in the device's storage, so a name used again is another file. */
private class Folder(
    vararg held: Pair<String, ByteArray>,
) {
    val files = held.associateTo(linkedMapOf()) { (name, bytes) -> name to StoredFile(bytes) }
    val changes = mutableListOf<String>()
    var besideInstead: Beside? = null
    var besideKnown: DocumentContent? = null
    var beforeContent: () -> Unit = {}
    var beforeMake: () -> Unit = {}
    var beforeOpen: () -> Unit = {}
    var beforeWrite: (Int) -> Unit = {}
    var beforeDelete: (String) -> Unit = {}
    var readBack: (ByteArray) -> InputStream? = ::ByteArrayInputStream

    fun held(): Map<String, String> = synchronized(files) { files.mapValues { (_, file) -> String(file.bytes) } }

    fun put(
        name: String,
        file: StoredFile = StoredFile(),
    ) = synchronized(files) { files[name] = file }

    fun remove(name: String): StoredFile? = synchronized(files) { files.remove(name) }

    fun fileAt(name: String): StoredFile = synchronized(files) { files[name] } ?: throw FileNotFoundException(name)
}

/** Empties a file as it opens it, as the harshest provider does. */
private class FolderDocument(
    private val folder: Folder,
    private val name: String,
    override val id: String = name,
    private val known: DocumentContent? = null,
) : BackupDocument {
    override fun content(): DocumentContent {
        folder.beforeContent()
        return known ?: if (folder.fileAt(name).bytes.isEmpty()) DocumentContent.NOTHING else DocumentContent.SOMETHING
    }

    override fun isEmptyFile() = folder.fileAt(name).bytes.isEmpty()

    override fun size() =
        folder
            .fileAt(name)
            .bytes.size
            .toLong()

    override fun write(): OutputStream {
        folder.beforeOpen()
        folder.changes += "write $name"
        val file = folder.fileAt(name)
        file.bytes = ByteArray(0)
        return object : OutputStream() {
            override fun write(value: Int) = write(byteArrayOf(value.toByte()))

            override fun write(
                buffer: ByteArray,
                offset: Int,
                length: Int,
            ) {
                folder.beforeWrite(file.bytes.size)
                file.bytes += buffer.copyOfRange(offset, offset + length)
            }
        }
    }

    override fun replace(mayEmpty: () -> Boolean): OutputStream? =
        throw AssertionError("a backup never empties a document that holds something")

    override fun read(): InputStream? = folder.readBack(folder.fileAt(name).bytes)

    override fun delete() {
        folder.beforeDelete(name)
        folder.changes += "delete $name"
        folder.remove(name)
    }

    override fun makeBeside(): Beside {
        folder.beforeMake()
        folder.besideInstead?.let { return it }
        folder.changes += "make $BESIDE"
        folder.put(BESIDE)
        return Beside.Made(FolderDocument(folder, BESIDE, known = folder.besideKnown))
    }

    override fun takeName() {
        val taken = if (folder.files.containsKey(PICKED)) "$PICKED (1)" else PICKED
        folder.remove(name)?.let { folder.put(taken, it) }
    }
}

private class HeldStep {
    private val over = CountDownLatch(1)

    fun hold() = over.await()

    fun end() = over.countDown()
}

class BackupSavesTest {
    private val older = "an older backup"
    private val backup = String(CharArray(3 * DEFAULT_BUFFER_SIZE) { 'a' + it % 26 })
    private val source = { backup.byteInputStream() }
    private val executor = Executors.newCachedThreadPool()
    private val saves = BackupSaves(TimedSteps(executor))

    private fun finished() {
        executor.shutdown()
        assertEquals(true, executor.awaitTermination(WAIT_SECONDS, TimeUnit.SECONDS))
    }

    private fun failures(): Map<String, Folder.() -> Unit> =
        mapOf(
            "the document does not open" to { beforeOpen = { throw SecurityException("refused") } },
            "the first bytes fail" to { beforeWrite = { throw IOException("full") } },
            "the storage fills halfway" to { beforeWrite = { if (it > 0) throw IOException("full") } },
            "memory runs out halfway" to { beforeWrite = { if (it > 0) throw OutOfMemoryError("provider") } },
            "the copy reads back cut" to { readBack = { it.copyOf(it.size / 2).inputStream() } },
            "the copy reads back changed" to { readBack = { it.reversedArray().inputStream() } },
            "the copy does not read back" to { readBack = { throw FileNotFoundException("offline") } },
            "the copy reads back as nothing" to { readBack = { null } },
        )

    private fun stalls(): Map<String, Folder.(HeldStep) -> Unit> =
        mapOf(
            "as the document opens" to { stall -> beforeOpen = stall::hold },
            "on the first bytes" to { stall -> beforeWrite = { stall.hold() } },
            "halfway" to { stall -> beforeWrite = { if (it == DEFAULT_BUFFER_SIZE) stall.hold() } },
            "on the last bytes" to { stall -> beforeWrite = { if (it == 2 * DEFAULT_BUFFER_SIZE) stall.hold() } },
            "as the copy is read back" to { stall ->
                readBack = {
                    stall.hold()
                    it.inputStream()
                }
            },
        )

    /** What a save over [held] ends with and leaves behind, for each step it fails at. */
    private fun afterFailures(held: ByteArray) =
        failures().mapValues { (_, fail) ->
            val folder = Folder(PICKED to held).apply(fail)
            saves.save(FolderDocument(folder, PICKED), LONG, source) to folder.held()
        }

    /** What a save over [held] ends with, holds as the reader is told so and leaves behind, for each step it stalls at. */
    private fun afterStalls(held: ByteArray) =
        stalls().mapValues { (_, hold) ->
            val stall = HeldStep()
            val folder = Folder(PICKED to held).apply { hold(stall) }
            val executor = Executors.newCachedThreadPool()
            val ending = BackupSaves(TimedSteps(executor)).save(FolderDocument(folder, PICKED), SHORT, source)
            val heldMeanwhile = folder.held()[PICKED]
            stall.end()
            executor.shutdown()
            executor.awaitTermination(WAIT_SECONDS, TimeUnit.SECONDS)
            Triple(ending, heldMeanwhile, folder.held())
        }

    @Test
    fun `an older backup survives a save over it that fails at any step`() {
        assertEquals(
            failures().mapValues { BackupEnding.Failed to mapOf(PICKED to older) },
            afterFailures(older.toByteArray()),
        )
    }

    @Test
    fun `an older backup survives a save over it whose own copy is gone`() {
        val folder = Folder(PICKED to older.toByteArray())

        val ending = saves.save(FolderDocument(folder, PICKED), LONG) { throw FileNotFoundException("staged") }

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(mapOf(PICKED to older), folder.held())
    }

    @Test
    fun `an older backup survives a save over it that stalls and goes on after the reader was told it failed`() {
        assertEquals(
            stalls().mapValues { Triple(BackupEnding.Failed, older, mapOf(PICKED to older)) },
            afterStalls(older.toByteArray()),
        )
    }

    @Test
    fun `an older backup survives a save over it that stalls before anything is made beside it`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to older.toByteArray()).apply { beforeMake = stall::hold }

        val ending = saves.save(FolderDocument(folder, PICKED), SHORT, source)
        stall.end()
        finished()

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(mapOf(PICKED to older), folder.held())
    }

    @Test
    fun `a save given up while the provider says what the document holds opens nothing`() {
        for ((held, left) in mapOf("" to emptyMap(), older to mapOf(PICKED to older))) {
            val stall = HeldStep()
            val folder = Folder(PICKED to held.toByteArray()).apply { beforeContent = stall::hold }
            val executor = Executors.newCachedThreadPool()

            val ending = BackupSaves(TimedSteps(executor)).save(FolderDocument(folder, PICKED), SHORT, source)
            stall.end()
            executor.shutdown()

            assertEquals(true, executor.awaitTermination(WAIT_SECONDS, TimeUnit.SECONDS))
            assertEquals(BackupEnding.Failed, ending)
            assertEquals(emptyList<String>(), folder.changes.filterNot { it == "delete $PICKED" })
            assertEquals(left, folder.held())
        }
    }

    @Test
    fun `a save given up halfway writes no further piece`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to ByteArray(0))
        val pieces = mutableListOf<Int>()
        folder.beforeWrite = {
            pieces += it
            if (it == DEFAULT_BUFFER_SIZE) stall.hold()
        }

        val ending = saves.save(FolderDocument(folder, PICKED), UNTIL_HELD, source)
        stall.end()
        finished()

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(listOf(0, DEFAULT_BUFFER_SIZE), pieces)
    }

    @Test
    fun `an older backup is deleted only once the new one is whole beside it and then takes its name`() {
        val folder = Folder(PICKED to older.toByteArray())
        val besideAsTheOldOneGoes = mutableListOf<String?>()
        folder.beforeDelete = { besideAsTheOldOneGoes += folder.held()[BESIDE] }

        val ending = saves.save(FolderDocument(folder, PICKED), LONG, source)

        assertEquals(BackupEnding.Saved, ending)
        assertEquals(listOf(backup), besideAsTheOldOneGoes)
        assertEquals(listOf("make $BESIDE", "write $BESIDE", "delete $PICKED"), folder.changes)
        assertEquals(mapOf(PICKED to backup), folder.held())
    }

    @Test
    fun `a verified backup is reported saved even when the older one takes too long to go`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to older.toByteArray()).apply { beforeDelete = { stall.hold() } }

        val ending = saves.save(FolderDocument(folder, PICKED), UNTIL_HELD, source)
        val heldMeanwhile = folder.held()
        stall.end()
        finished()

        assertEquals(BackupEnding.Saved, ending)
        assertEquals(mapOf(PICKED to older, BESIDE to backup), heldMeanwhile)
        assertEquals(mapOf(PICKED to backup), folder.held())
    }

    @Test
    fun `a file is left alone where nothing can be made beside it`() {
        val folder = Folder(PICKED to older.toByteArray()).apply { besideInstead = Beside.Refused }

        val ending = saves.save(FolderDocument(folder, PICKED), LONG, source)

        assertEquals(BackupEnding.NameTaken, ending)
        assertEquals(emptyList<String>(), folder.changes)
        assertEquals(mapOf(PICKED to older), folder.held())
    }

    @Test
    fun `a full storage fails the save rather than blaming the name`() {
        val folder = Folder(PICKED to older.toByteArray()).apply { besideInstead = Beside.Failed }

        val ending = saves.save(FolderDocument(folder, PICKED), LONG, source)

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(emptyList<String>(), folder.changes)
        assertEquals(mapOf(PICKED to older), folder.held())
    }

    @Test
    fun `only a provider that forbids a document there refuses the place`() {
        val made = FolderDocument(Folder(), BESIDE)

        assertEquals(Beside.Made(made), beside { made })
        val answers = listOf(SecurityException("no access"), UnsupportedOperationException("never"), IllegalStateException("full"))
        assertEquals(listOf(Beside.Refused, Beside.Refused, Beside.Failed), answers.map { beside { throw it } })
        assertEquals(Beside.Failed, beside { null })
    }

    @Test
    fun `a new document beside the older one that will not say it is empty is removed unwritten`() {
        val folder = Folder(PICKED to older.toByteArray()).apply { besideKnown = DocumentContent.UNKNOWN }

        val ending = saves.save(FolderDocument(folder, PICKED), LONG, source)

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(listOf("make $BESIDE", "delete $BESIDE"), folder.changes)
        assertEquals(mapOf(PICKED to older), folder.held())
    }

    @Test
    fun `a document beside the older one that something has filled since is left alone`() {
        val folder = Folder(PICKED to older.toByteArray()).apply { besideKnown = DocumentContent.SOMETHING }

        val ending = saves.save(FolderDocument(folder, PICKED), LONG, source)

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(listOf("make $BESIDE"), folder.changes)
        assertEquals(older, folder.held()[PICKED])
    }

    @Test
    fun `a file the provider will not tell from an empty one is neither written nor deleted`() {
        val folder = Folder(PICKED to older.toByteArray())

        val ending = saves.save(FolderDocument(folder, PICKED, known = DocumentContent.UNKNOWN), LONG, source)

        assertEquals(BackupEnding.PlaceRefused, ending)
        assertEquals(emptyList<String>(), folder.changes)
        assertEquals(mapOf(PICKED to older), folder.held())
    }

    @Test
    fun `a new document keeps the backup and is deleted when the save fails`() {
        val kept = Folder(PICKED to ByteArray(0))
        assertEquals(BackupEnding.Saved, saves.save(FolderDocument(kept, PICKED), LONG, source))
        assertEquals(mapOf(PICKED to backup), kept.held())

        assertEquals(
            failures().mapValues { BackupEnding.Failed to emptyMap<String, String>() },
            afterFailures(ByteArray(0)),
        )
    }

    @Test
    fun `a new document is deleted once a stalled save goes on`() {
        val ends = afterStalls(ByteArray(0)).mapValues { (_, end) -> end.first to end.third }

        assertEquals(stalls().mapValues { BackupEnding.Failed to emptyMap<String, String>() }, ends)
    }

    @Test
    fun `a stalled save that goes on leaves a backup saved under its name since`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to ByteArray(0))
        folder.beforeWrite = { if (it == DEFAULT_BUFFER_SIZE) stall.hold() }
        val later = "a later backup"

        val first = saves.save(FolderDocument(folder, PICKED), UNTIL_HELD, source)
        folder.remove(PICKED)
        folder.put(PICKED)
        val second = saves.save(FolderDocument(folder, PICKED, id = "the same through another provider"), LONG) { later.byteInputStream() }
        stall.end()
        finished()

        assertEquals(listOf(BackupEnding.Failed, BackupEnding.Saved), listOf(first, second))
        assertEquals(mapOf(PICKED to later), folder.held())
    }

    @Test
    fun `a stalled write that then fails leaves nothing, even once the app has let go of its own copy`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to ByteArray(0))
        folder.beforeWrite = {
            if (it == DEFAULT_BUFFER_SIZE) {
                stall.hold()
                throw IOException("full")
            }
        }
        var isStaged = true

        val ending =
            saves.save(FolderDocument(folder, PICKED), UNTIL_HELD) {
                if (isStaged) source() else throw FileNotFoundException("staged")
            }
        isStaged = false
        stall.end()
        finished()

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(emptyMap<String, String>(), folder.held())
    }

    @Test
    fun `a stalled save that goes on leaves a file that reads back cut where the two still agree`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to ByteArray(0))
        folder.beforeWrite = { if (it == DEFAULT_BUFFER_SIZE) stall.hold() }
        val later = backup.take(DEFAULT_BUFFER_SIZE) + "a later backup"

        val ending = saves.save(FolderDocument(folder, PICKED), UNTIL_HELD, source)
        folder.put(PICKED, StoredFile(later.toByteArray()))
        folder.readBack = { it.copyOf(DEFAULT_BUFFER_SIZE).inputStream() }
        stall.end()
        finished()

        assertEquals(BackupEnding.Failed, ending)
        assertEquals(mapOf(PICKED to later), folder.held())
    }

    @Test
    fun `a document a stalled save may still write to takes no other save until that one ends`() {
        val stall = HeldStep()
        val folder = Folder(PICKED to ByteArray(0)).apply { beforeWrite = { stall.hold() } }

        saves.save(FolderDocument(folder, PICKED), UNTIL_HELD, source)
        val meanwhile = saves.save(FolderDocument(folder, PICKED), LONG, source)
        val elsewhere = Folder(PICKED to ByteArray(0))
        val other = saves.save(FolderDocument(elsewhere, PICKED, id = "another"), LONG, source)
        stall.end()
        finished()

        assertEquals(listOf(BackupEnding.Failed, BackupEnding.Saved), listOf(meanwhile, other))
        assertEquals(listOf("write $PICKED", "delete $PICKED"), folder.changes)
    }

    @Test
    fun `a backup that cannot replace the older one is kept beside it`() {
        val folder = Folder(PICKED to older.toByteArray())
        val stubborn =
            object : BackupDocument by FolderDocument(folder, PICKED) {
                override fun delete() = Unit
            }

        val ending = saves.save(stubborn, LONG, source)

        assertEquals(BackupEnding.Saved, ending)
        assertEquals(mapOf(PICKED to older, "$PICKED (1)" to backup), folder.held())
    }
}
