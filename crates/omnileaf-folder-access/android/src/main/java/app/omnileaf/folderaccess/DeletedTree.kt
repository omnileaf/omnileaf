package app.omnileaf.folderaccess

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import java.io.FileNotFoundException

/** Whether a picked folder was deleted from the device's own storage or a card in it now; Android never tells apps where a USB stick is. */
public fun isTreeDeleted(
    context: Context,
    tree: Uri,
): Boolean {
    val address = DocumentAddress(tree.authority ?: return false, DocumentsContract.getTreeDocumentId(tree))
    val volumes = context.getSystemService(StorageManager::class.java).knownVolumes(context)
    return isDeletedFrom(volumes, address) { isMissedByItsProvider(context.contentResolver, tree) }
}

/** Another provider may only be offline, and the storage provider misses a card's folders for a moment once the card is in. */
internal fun isDeletedFrom(
    mounted: List<KnownVolume>,
    tree: DocumentAddress,
    isMissed: () -> Boolean,
): Boolean {
    if (tree.authority != EXTERNAL_STORAGE_AUTHORITY) return false
    val volume = mounted.firstOrNull { it.id.equals(volumeIdOf(tree), ignoreCase = true) } ?: return false
    return volume.hasFolder("") && volume.lacks(pathInVolumeOf(tree)) && isMissed()
}

/** A provider asked for a path, unlike one asked for a listing, tells a folder it cannot find from every other failure. */
private fun isMissedByItsProvider(
    resolver: ContentResolver,
    tree: Uri,
): Boolean =
    try {
        DocumentsContract.findDocumentPath(
            resolver,
            DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)),
        )
        false
    } catch (_: FileNotFoundException) {
        true
    }
