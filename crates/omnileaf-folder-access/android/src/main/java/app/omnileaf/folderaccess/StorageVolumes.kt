package app.omnileaf.folderaccess

import android.content.Context
import android.os.Environment
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File

internal const val EXTERNAL_STORAGE_AUTHORITY = "com.android.externalstorage.documents"
internal const val VOLUME_SEPARATOR = ':'
internal const val PRIMARY_VOLUME = "primary"

/** Android's external storage provider keeps this root for the Documents folder of the primary volume. */
private const val HOME_ROOT = "home"
private const val DOCUMENTS_FOLDER = "Documents"
private val READABLE_STATES = setOf(Environment.MEDIA_MOUNTED, Environment.MEDIA_MOUNTED_READ_ONLY)

internal data class Volume(
    val uuid: String?,
    val isPrimary: Boolean,
    val state: String,
) {
    constructor(volume: StorageVolume) : this(volume.uuid, volume.isPrimary, volume.state)

    /** Android's external storage provider names the primary volume `primary` and every other after its UUID. */
    val id: String? get() = if (isPrimary) PRIMARY_VOLUME else uuid

    fun isNamed(volumeId: String): Boolean = if (volumeId == PRIMARY_VOLUME) isPrimary else uuid.equals(volumeId, ignoreCase = true)
}

/** A mounted volume, by its id in the external storage provider and as Android describes it. */
internal class KnownVolume(
    val id: String,
    val name: String?,
    val lacks: (path: String) -> Boolean = { false },
    val hasFolder: (path: String) -> Boolean,
)

/** Android's downloads and media providers keep their documents on the primary volume and name no volume. */
internal fun volumeIdOf(tree: DocumentAddress): String {
    if (tree.authority != EXTERNAL_STORAGE_AUTHORITY) return PRIMARY_VOLUME
    val root = tree.documentId.substringBefore(VOLUME_SEPARATOR)
    return if (root == HOME_ROOT) PRIMARY_VOLUME else root
}

/** Where a tree of the external storage provider lies below the top of its volume. */
internal fun pathInVolumeOf(tree: DocumentAddress): String {
    val path = tree.documentId.substringAfter(VOLUME_SEPARATOR, "")
    val isInDocuments = tree.documentId.substringBefore(VOLUME_SEPARATOR) == HOME_ROOT
    return if (isInDocuments) "$DOCUMENTS_FOLDER/$path".removeSuffix("/") else path
}

/** A volume taken out is either left out of the list or listed in a state nothing can be read in. */
internal fun List<Volume>.isMounted(volumeId: String): Boolean = any { it.isNamed(volumeId) && it.state in READABLE_STATES }

internal fun StorageManager.volumes(): List<Volume> = storageVolumes.map(::Volume)

/** Each mounted volume, whose folders an app may see are there without a grant to read them. */
internal fun StorageManager.knownVolumes(context: Context): List<KnownVolume> =
    storageVolumes.mapNotNull { volume ->
        val id = Volume(volume).id
        val top = volume.directory
        if (id == null || top == null) {
            null
        } else {
            KnownVolume(id, volume.getDescription(context), { isMissing(File(top, it)) }) { File(top, it).isDirectory }
        }
    }

/** `File` answers for a failing card as it does for a missing file, and only the number of the error tells them apart. */
private fun isMissing(file: File): Boolean =
    try {
        Os.stat(file.path)
        false
    } catch (error: ErrnoException) {
        error.errno == OsConstants.ENOENT
    }
