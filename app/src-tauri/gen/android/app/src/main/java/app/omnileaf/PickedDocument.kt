package app.omnileaf

import java.io.InputStream
import java.io.OutputStream

/** What a picked document is known to hold; only one known to hold nothing is ever written to or deleted. */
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

    fun read(): InputStream?

    fun delete()
}
