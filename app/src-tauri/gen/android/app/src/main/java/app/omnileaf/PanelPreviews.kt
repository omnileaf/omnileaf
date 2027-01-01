package app.omnileaf

/** The approved crop that may leave the app, answered by the Rust side, which takes it back as soon as its page is hidden or closed. */
internal interface PanelPreviews {
    /** The exact picture the reader approved, or null once the preview was taken back; it holds its memory until it is closed. */
    fun png(token: String): PanelPng?

    fun isLive(token: String): Boolean
}

/** The JNI entries of the previews, whose library the app loads before any screen of it shows. */
internal object NativePanelPreviews : PanelPreviews {
    init {
        System.loadLibrary("omnileaf_app")
    }

    override fun png(token: String): PanelPng? = openPicture(token).takeIf { it != NOT_LIVE }?.let(::Held)

    external override fun isLive(token: String): Boolean

    external fun revoke()

    private external fun openPicture(token: String): Long

    private external fun pictureSize(picture: Long): Int

    private external fun copyPicture(
        picture: Long,
        from: Int,
        buffer: ByteArray,
        offset: Int,
        length: Int,
    ): Boolean

    private external fun closePicture(picture: Long)

    private class Held(
        private val picture: Long,
    ) : PanelPng {
        override val size: Int = pictureSize(picture)

        override fun copy(
            from: Int,
            buffer: ByteArray,
            offset: Int,
            length: Int,
        ): Boolean = copyPicture(picture, from, buffer, offset, length)

        override fun close() = closePicture(picture)
    }

    private const val NOT_LIVE = 0L
}
