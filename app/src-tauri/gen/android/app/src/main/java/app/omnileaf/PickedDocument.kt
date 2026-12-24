package app.omnileaf

import java.io.InputStream
import java.io.OutputStream

/** What a picked document is known to hold. */
internal enum class DocumentContent {
    NOTHING,
    SOMETHING,

    /** The provider does not say, so the document may be a file of someone else's. */
    UNKNOWN,
}

/** The document the reader made, or an existing one they tapped, in the system's Save picker. */
internal interface PickedDocument {
    fun content(): DocumentContent

    /** Opens the document without emptying it, so an open that comes late cannot undo a save made since. */
    fun write(): OutputStream?

    /** Opens the document and empties it, though a provider may leave what it held. */
    fun replace(): OutputStream?

    fun read(): InputStream?

    /** The size the provider gives the document, or null where it gives none or two that differ. */
    fun size(): Long?

    fun delete()
}
