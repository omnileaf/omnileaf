package app.omnileaf

import android.app.Activity
import android.content.ActivityNotFoundException
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import app.omnileaf.folderaccess.SystemPickers
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/** Asks for one picture with Android's photo picker, which needs no permission and shares nothing else. */
@TauriPlugin
class CoverPicturePlugin(
    private val activity: Activity,
) : Plugin(activity) {
    private val picker = PickVisualMedia()

    @Command
    fun pickCoverPicture(invoke: Invoke) {
        val pictures = PickVisualMediaRequest(PickVisualMedia.ImageOnly)
        try {
            startActivityForResult(invoke, picker.createIntent(activity, pictures), "coverPicturePicked")
            SystemPickers.opened(invoke) { answer(invoke, null) }
        } catch (error: ActivityNotFoundException) {
            invoke.reject(NO_PICKER, error)
        } catch (error: IllegalStateException) {
            invoke.reject(NO_PICKER, error)
        }
    }

    @ActivityCallback
    fun coverPicturePicked(
        invoke: Invoke,
        result: ActivityResult,
    ) {
        if (!SystemPickers.answered(invoke)) return
        answer(invoke, picker.parseResult(result.resultCode, result.data))
    }
}

private const val NO_PICKER = "open the photo picker"

private fun answer(
    invoke: Invoke,
    picture: Uri?,
) {
    invoke.resolve(JSObject().put("uri", picture?.toString()))
}
