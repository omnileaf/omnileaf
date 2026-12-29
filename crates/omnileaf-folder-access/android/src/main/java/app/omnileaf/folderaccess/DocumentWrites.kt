package app.omnileaf.folderaccess

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** Writes the pieces sent until an empty one, and answers a zero only when every byte was taken, synced and closed upon. */
internal fun takeWrites(
    document: WritableDocument,
    pieces: InputStream,
    answers: OutputStream,
) {
    val sent = DataInputStream(pieces)
    val piece = ByteArray(READ_AT_ONCE)
    while (true) {
        val count = sent.readInt()
        if (count == 0) break
        if (count !in 0..piece.size) throw IOException("a piece of $count bytes was sent")
        sent.readFully(piece, 0, count)
        document.write(piece, count)
    }
    document.sync()
    document.close()
    DataOutputStream(answers).writeInt(WRITTEN)
}

/** Has [write] take what is left from an offset on until nothing is, since it may take less than it is given. */
internal inline fun writeWhole(
    count: Int,
    write: (from: Int, left: Int) -> Int,
) {
    var written = 0
    while (written < count) {
        val taken = write(written, count - written)
        if (taken <= 0) throw IOException("nothing more could be written")
        written += taken
    }
}
