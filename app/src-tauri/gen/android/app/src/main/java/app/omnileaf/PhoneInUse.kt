package app.omnileaf

import android.app.KeyguardManager
import android.content.Context
import android.os.PowerManager

internal fun isScreenOn(context: Context): Boolean = context.getSystemService(PowerManager::class.java)?.isInteractive != false

internal fun isPhoneLocked(context: Context): Boolean = context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked == true
