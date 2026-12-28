package app.omnileaf

import android.app.Activity
import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor

private const val HELD_FOR_MS = "heldForMs"

/** The one thread wry takes a page's requests on, which it keeps to itself. */
private val pageRequests: Executor by lazy {
    val thread = Ipc::class.java.declaredFields.single { Executor::class.java.isAssignableFrom(it.type) }
    thread.isAccessible = true
    thread.get(null) as Executor
}

/** Keeps the page's requests back until the next screen closes, then lets them all go while the main thread is held. */
class SlowCloseReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        val app = context.applicationContext as Application
        val closing = CountDownLatch(1)
        pageRequests.execute(closing::await)
        app.registerActivityLifecycleCallbacks(SlowClose(app, closing, intent.getLongExtra(HELD_FOR_MS, 0)))
        resultCode = Activity.RESULT_OK
    }
}

private class SlowClose(
    private val app: Application,
    private val closing: CountDownLatch,
    private val heldForMs: Long,
) : Application.ActivityLifecycleCallbacks {
    override fun onActivityPreDestroyed(activity: Activity) {
        app.unregisterActivityLifecycleCallbacks(this)
        closing.countDown()
        SystemClock.sleep(heldForMs)
    }

    override fun onActivityCreated(
        activity: Activity,
        savedInstanceState: Bundle?,
    ) = Unit

    override fun onActivityStarted(activity: Activity) = Unit

    override fun onActivityResumed(activity: Activity) = Unit

    override fun onActivityPaused(activity: Activity) = Unit

    override fun onActivityStopped(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(
        activity: Activity,
        outState: Bundle,
    ) = Unit

    override fun onActivityDestroyed(activity: Activity) = Unit
}
