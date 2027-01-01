package app.omnileaf

import android.content.Intent
import android.provider.MediaStore
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia

/** The photo picker of Google Play services, whose action androidx keeps to itself. */
private const val ACTION_PICK_IMAGES_IN_PLAY_SERVICES = "com.google.android.gms.provider.action.PICK_IMAGES"

private val OWN_SCREENS =
    setOf(
        Intent.ACTION_OPEN_DOCUMENT_TREE,
        Intent.ACTION_OPEN_DOCUMENT,
        Intent.ACTION_CREATE_DOCUMENT,
        Intent.ACTION_GET_CONTENT,
        Intent.ACTION_SEND,
        Intent.ACTION_SEND_MULTIPLE,
        Intent.ACTION_CHOOSER,
        MediaStore.ACTION_PICK_IMAGES,
        PickVisualMedia.ACTION_SYSTEM_FALLBACK_PICK_IMAGES,
        ACTION_PICK_IMAGES_IN_PLAY_SERVICES,
    )

internal fun isOwnScreen(action: String?): Boolean = action in OWN_SCREENS
