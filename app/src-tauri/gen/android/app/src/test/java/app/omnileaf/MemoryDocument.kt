package app.omnileaf

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** A document in memory whose provider can stall or fail at each step. */
internal class MemoryDocument(
    @Volatile private var content: ByteArray? = ByteArray(0),
    private val isEmptiedToReplace: Boolean = true,
    private val listedSize: (Int) -> Long? = { it.toLong() },
    override val id: String = "memory",
) : PickedDocument {
    val changes = mutableListOf<String>()
    var beforeEmptying: () -> Unit = {}
    var whileEmptying: () -> Unit = {}
    var beforeWrite: () -> Unit = {}
    var beforeRead: () -> Unit = {}
    var beforeDelete: () -> Unit = {}

    @Volatile var written = 0
        private set
    val bytes: ByteArray?
        get() = content

    override fun content() = if (content?.isNotEmpty() == true) DocumentContent.SOMETHING else DocumentContent.NOTHING

    override fun isEmptyFile() = content?.isEmpty() == true

    override fun size() = listedSize(content?.size ?: 0)

    override fun write(): OutputStream {
        changes += "write"
        return output()
    }

    override fun replace(mayEmpty: () -> Boolean): OutputStream? {
        beforeEmptying()
        if (!mayEmpty()) return null
        changes += "replace"
        whileEmptying()
        if (isEmptiedToReplace) lose()
        return output()
    }

    fun lose() {
        content = ByteArray(0)
    }

    private fun output(): OutputStream {
        if (content == null) throw IOException("deleted")
        return object : ByteArrayOutputStream() {
            override fun write(
                buffer: ByteArray,
                offset: Int,
                length: Int,
            ) {
                beforeWrite()
                super.write(buffer, offset, length)
                content = toByteArray() + (content ?: throw IOException("deleted")).drop(size())
                written = size()
            }
        }
    }

    override fun read(): InputStream {
        beforeRead()
        return ByteArrayInputStream(content ?: throw IOException("deleted"))
    }

    override fun delete() {
        beforeDelete()
        changes += "delete"
        content = null
    }
}
