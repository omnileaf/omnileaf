package app.omnileaf.folderaccess

import android.content.Context
import android.net.Uri
import android.os.CancellationSignal
import android.os.storage.StorageManager
import app.tauri.plugin.JSObject

internal class TreeStandings(
    private val context: Context,
    private val grants: TreeGrants,
) {
    /** Android tells both of these itself, without asking the tree's provider. */
    fun of(tree: Uri): JSObject {
        val address = requireNotNull(treeAddressOf(tree)) { "ask after an address that is no tree" }
        val volumes = context.getSystemService(StorageManager::class.java).volumes()
        return JSObject()
            .put("isVolumeMounted", volumes.isMounted(volumeIdOf(address)))
            .put("isGranted", grants.canRead(tree))
    }

    fun checkTop(
        tree: Uri,
        signal: CancellationSignal,
    ) = checkTreeTop(context.contentResolver, tree, signal)
}
