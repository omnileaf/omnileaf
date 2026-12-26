package app.omnileaf.folderaccess

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject

internal const val READ_GRANT = Intent.FLAG_GRANT_READ_URI_PERMISSION
internal const val READ_WRITE_GRANT = READ_GRANT or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

/** Some pickers grant read access only, and persisting a write grant they never gave throws a `SecurityException`. */
internal fun takeTreeGrant(take: (flags: Int) -> Unit): Int =
    try {
        take(READ_WRITE_GRANT)
        READ_WRITE_GRANT
    } catch (_: SecurityException) {
        take(READ_GRANT)
        READ_GRANT
    }

internal fun isWritable(granted: Int): Boolean = granted and Intent.FLAG_GRANT_WRITE_URI_PERMISSION != 0

/** Releasing a mode Android never persisted throws a `SecurityException`, so only the modes still held are released. */
internal fun modesToRelease(held: Int): Int = held and READ_WRITE_GRANT

internal class TreeGrants(
    private val resolver: ContentResolver,
) {
    /** Whether the app may write there too, as far as Android has kept the access it took. */
    fun keep(tree: Uri): Boolean = isWritable(takeTreeGrant { flags -> resolver.takePersistableUriPermission(tree, flags) })

    fun all(): JSObject {
        val grants =
            resolver.persistedUriPermissions
                .filter { (it.isReadPermission || it.isWritePermission) && DocumentsContract.isTreeUri(it.uri) }
                .map { JSObject().put("uri", it.uri.toString()).put("persistedAtMs", it.persistedTime) }
        return JSObject().put("grants", JSArray(grants))
    }

    fun canRead(tree: Uri): Boolean = (persistedFlags(tree) and READ_GRANT) != 0

    fun canWrite(tree: Uri): Boolean = isWritable(persistedFlags(tree))

    fun release(tree: Uri) {
        val held = modesToRelease(persistedFlags(tree))
        if (held != 0) resolver.releasePersistableUriPermission(tree, held)
    }

    private fun persistedFlags(tree: Uri): Int {
        val grant = resolver.persistedUriPermissions.firstOrNull { it.uri == tree } ?: return 0
        val read = if (grant.isReadPermission) READ_GRANT else 0
        val write = if (grant.isWritePermission) Intent.FLAG_GRANT_WRITE_URI_PERMISSION else 0
        return read or write
    }
}
