package app.omnileaf.folderaccess

import android.content.Context
import android.content.pm.PackageManager
import android.content.pm.ProviderInfo
import android.net.Uri
import android.os.Build
import android.os.storage.StorageManager

internal class StorageNames(
    private val context: Context,
) {
    private val packageManager = context.packageManager

    fun of(
        tree: Uri,
        documentId: String,
    ): String? =
        when (val authority = tree.authority) {
            null -> null
            EXTERNAL_STORAGE_AUTHORITY -> volumeDescription(volumeIdOf(DocumentAddress(authority, documentId)))
            else -> providerLabel(authority)
        }

    private fun volumeDescription(volumeId: String): String? =
        context
            .getSystemService(StorageManager::class.java)
            ?.storageVolumes
            ?.firstOrNull { Volume(it).isNamed(volumeId) }
            ?.getDescription(context)

    /** Android shows a provider's root titles only to apps holding `MANAGE_DOCUMENTS`, so its label stands in. */
    private fun providerLabel(authority: String): String? = provider(authority)?.loadLabel(packageManager)?.toString()

    private fun provider(authority: String): ProviderInfo? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.resolveContentProvider(authority, PackageManager.ComponentInfoFlags.of(0))
        } else {
            legacyProvider(authority)
        }

    /** Android 13 deprecated this form, which is the only one before it. */
    @Suppress("DEPRECATION")
    private fun legacyProvider(authority: String): ProviderInfo? = packageManager.resolveContentProvider(authority, 0)
}
