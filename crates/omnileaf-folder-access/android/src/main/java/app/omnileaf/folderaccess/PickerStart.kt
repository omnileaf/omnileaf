package app.omnileaf.folderaccess

private const val PATH_SEPARATOR = '/'
private const val VOLUME_SEPARATOR = ':'
private const val EXTERNAL_STORAGE = "com.android.externalstorage.documents"
private const val PRIMARY_DOCUMENTS = "primary:Documents"

/** The external storage provider writes a folder's document id as its volume, a colon and its path below the volume. */
internal fun parentDocumentId(documentId: String): String =
    when {
        documentId.contains(PATH_SEPARATOR) -> documentId.substringBeforeLast(PATH_SEPARATOR)
        documentId.contains(VOLUME_SEPARATOR) -> documentId.substringBefore(VOLUME_SEPARATOR) + VOLUME_SEPARATOR
        else -> documentId
    }

/** Android's picker opens wherever it was last left unless it is given a place, so a plain pick starts in the phone's Documents folder. */
internal fun pickerStart(lost: DocumentAddress?): DocumentAddress =
    lost?.let { DocumentAddress(it.authority, parentDocumentId(it.documentId)) }
        ?: DocumentAddress(EXTERNAL_STORAGE, PRIMARY_DOCUMENTS)
