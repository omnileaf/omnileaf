package app.omnileaf.folderaccess

import android.os.Environment
import android.os.storage.StorageManager
import android.os.storage.StorageVolume

internal const val EXTERNAL_STORAGE_AUTHORITY = "com.android.externalstorage.documents"
internal const val VOLUME_SEPARATOR = ':'
private const val PRIMARY_VOLUME = "primary"

/** Android's external storage provider keeps this root for the Documents folder of the primary volume. */
private const val HOME_ROOT = "home"
private val READABLE_STATES = setOf(Environment.MEDIA_MOUNTED, Environment.MEDIA_MOUNTED_READ_ONLY)

internal data class Volume(
    val uuid: String?,
    val isPrimary: Boolean,
    val state: String,
) {
    constructor(volume: StorageVolume) : this(volume.uuid, volume.isPrimary, volume.state)

    /** Android's external storage provider names the primary volume `primary` and every other after its UUID. */
    fun isNamed(volumeId: String): Boolean =
        if (volumeId == PRIMARY_VOLUME) isPrimary else uuid.equals(volumeId, ignoreCase = true)
}

/** Android's downloads and media providers keep their documents on the primary volume and name no volume. */
internal fun volumeIdOf(tree: DocumentAddress): String {
    if (tree.authority != EXTERNAL_STORAGE_AUTHORITY) return PRIMARY_VOLUME
    val root = tree.documentId.substringBefore(VOLUME_SEPARATOR)
    return if (root == HOME_ROOT) PRIMARY_VOLUME else root
}

/** A volume taken out is either left out of the list or listed in a state nothing can be read in. */
internal fun List<Volume>.isMounted(volumeId: String): Boolean = any { it.isNamed(volumeId) && it.state in READABLE_STATES }

internal fun StorageManager.volumes(): List<Volume> = storageVolumes.map(::Volume)
