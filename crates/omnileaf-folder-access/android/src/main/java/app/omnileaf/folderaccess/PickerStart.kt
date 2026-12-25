package app.omnileaf.folderaccess

private const val PATH_SEPARATOR = '/'
private const val PRIMARY_DOCUMENTS = "primary:Documents"

/** What a folder's place calls the primary volume when Android described none. */
private const val INTERNAL_STORAGE = "Internal storage"
private const val PLACE_SEPARATOR = " › "

/** The external storage provider writes a folder's document id as its volume, a colon and its path below the volume. */
internal fun parentDocumentId(documentId: String): String =
    when {
        documentId.contains(PATH_SEPARATOR) -> documentId.substringBeforeLast(PATH_SEPARATOR)
        documentId.contains(VOLUME_SEPARATOR) -> documentId.substringBefore(VOLUME_SEPARATOR) + VOLUME_SEPARATOR
        else -> documentId
    }

/**
 * Android's picker opens wherever it was last left unless it is given a place: the folder that held a [lost] one, else the
 * [oldPlace] worked out from words, else the phone's Documents folder.
 */
internal fun pickerStart(
    lost: DocumentAddress?,
    oldPlace: () -> DocumentAddress? = { null },
): DocumentAddress =
    lost?.let { DocumentAddress(it.authority, parentDocumentId(it.documentId)) }
        ?: oldPlace()
        ?: DocumentAddress(EXTERNAL_STORAGE_AUTHORITY, PRIMARY_DOCUMENTS)

/** The folder once called [name] at [place], or the nearest above it still there; null when this phone has no such volume. */
internal fun oldPlaceStart(
    name: String,
    place: String,
    volumes: List<KnownVolume>,
): DocumentAddress? {
    val (volumeName, above) = place.split(PLACE_SEPARATOR).let { it.first() to it.drop(1) }
    val path = above + name
    val named = volumes.filter { it.isCalled(volumeName) }
    if (named.isEmpty() || !path.all(::isFolderName)) return null
    val nearest =
        path.indices.reversed().firstNotNullOfOrNull { depth ->
            val folder = path.take(depth + 1).joinToString("$PATH_SEPARATOR")
            named.firstOrNull { it.hasFolder(folder) }?.let { "${it.id}$VOLUME_SEPARATOR$folder" }
        }
    return DocumentAddress(EXTERNAL_STORAGE_AUTHORITY, nearest ?: "${named.first().id}$VOLUME_SEPARATOR")
}

private fun KnownVolume.isCalled(volumeName: String): Boolean =
    volumeName == name || (id == PRIMARY_VOLUME && volumeName == INTERNAL_STORAGE)

private fun isFolderName(name: String): Boolean = name !in setOf("", ".", "..") && !name.contains(PATH_SEPARATOR)
