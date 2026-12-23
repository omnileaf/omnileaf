package app.omnileaf

internal const val EXTERNAL_STORAGE = "com.android.externalstorage.documents"

/** Where a file lies in the device's own storage or on a card or stick in it, whose document ids are a volume and a path. */
internal data class StoredPlace(
    val folderId: String,
    val name: String,
) {
    fun isIn(givenFolderId: String): Boolean {
        val within = if (givenFolderId.endsWith(':')) givenFolderId else "$givenFolderId/"
        return folderId == givenFolderId || folderId.startsWith(within)
    }
}

/** Null for any other provider, which may answer for bytes it has yet to store and so cannot vouch for a backup replacing another. */
internal fun storedPlace(
    authority: String?,
    documentId: String?,
): StoredPlace? {
    val path = documentId?.substringAfter(':', "").orEmpty()
    if (authority != EXTERNAL_STORAGE || documentId == null || path.isEmpty()) return null
    val name = path.substringAfterLast('/')
    return StoredPlace(documentId.removeSuffix(name).removeSuffix("/"), name)
}

/** The name a backup carries until it has replaced the one called [name], which a stopped app leaves behind as a file of its own. */
internal fun nameBeside(name: String): String {
    val extension = name.substringAfterLast('.', "")
    return if (extension.isEmpty()) "$name-new" else "${name.removeSuffix(".$extension")}-new.$extension"
}
