package app.omnileaf.folderaccess

/** A documents provider traces a document from the top of the granted tree, so a path starting elsewhere is one it can't vouch for. */
internal fun idsBelowTop(
    path: List<String>?,
    top: String,
): List<String>? = path?.takeIf { it.firstOrNull() == top }?.drop(1)
