package app.omnileaf

import android.content.Intent
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia

/** Android's own photo picker, whose constant lint allows only from Android 13 on. */
private const val ACTION_PICK_IMAGES = "android.provider.action.PICK_IMAGES"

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
        ACTION_PICK_IMAGES,
        PickVisualMedia.ACTION_SYSTEM_FALLBACK_PICK_IMAGES,
        ACTION_PICK_IMAGES_IN_PLAY_SERVICES,
    )

internal fun isOwnScreen(action: String?): Boolean = action in OWN_SCREENS
