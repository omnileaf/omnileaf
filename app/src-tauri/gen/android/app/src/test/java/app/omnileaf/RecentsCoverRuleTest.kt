package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test

class RecentsCoverRuleTest {
    private val rule = RecentsCoverRule().apply { cameToTheFront() }

    private fun hidesPage(
        isLockOn: Boolean = true,
        isBesideAnotherApp: Boolean = false,
    ): Boolean = rule.hidesPage(isLockOn, isBesideAnotherApp)

    @Test
    fun `shows the page while the app is in front`() {
        assertEquals(false, hidesPage())
    }

    @Test
    fun `hides the page of a screen made while another app is in front`() {
        assertEquals(true, RecentsCoverRule().hidesPage(isLockOn = true, isBesideAnotherApp = false))
    }

    @Test
    fun `hides the page once the app is no longer in front`() {
        rule.leftTheFront()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `leaves the page alone while the lock is off`() {
        rule.leftTheFront()

        assertEquals(false, hidesPage(isLockOn = false))
    }

    @Test
    fun `leaves the page alone beside another app`() {
        rule.leftTheFront()

        assertEquals(false, hidesPage(isBesideAnotherApp = true))
    }

    @Test
    fun `shows the page once the app is in front again`() {
        rule.leftTheFront()
        rule.cameToTheFront()

        assertEquals(false, hidesPage())
    }

    @Test
    fun `hides the page each time the app leaves the front`() {
        rule.leftTheFront()
        rule.cameToTheFront()
        rule.leftTheFront()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `leaves the page alone behind a permission question`() {
        rule.askedForPermission()
        rule.leftTheFront()

        assertEquals(false, hidesPage())
    }

    @Test
    fun `hides the page again after a permission question`() {
        rule.askedForPermission()
        rule.leftTheFront()
        rule.cameToTheFront()
        rule.leftTheFront()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `hides the page after a permission question answered without being shown`() {
        rule.askedForPermission()
        rule.permissionAnswered()
        rule.leftTheFront()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `hides the page as soon as recent apps is asked for`() {
        rule.recentsAskedFor()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `hides the page while recent apps has the focus`() {
        rule.recentsAskedFor()
        rule.lostFocus()
        rule.recentsWaitEnded()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `hides the page when recent apps takes the focus late`() {
        rule.recentsAskedFor()
        rule.recentsWaitEnded()
        rule.lostFocus()

        assertEquals(true, hidesPage())
    }

    @Test
    fun `shows the page when recent apps never opens`() {
        rule.recentsAskedFor()
        rule.recentsWaitEnded()

        assertEquals(false, hidesPage())
    }

    @Test
    fun `shows the page once recent apps has closed`() {
        rule.recentsAskedFor()
        rule.lostFocus()
        rule.cameToTheFront()

        assertEquals(false, hidesPage())
    }

    @Test
    fun `leaves the page alone when something else takes the focus`() {
        rule.recentsAskedFor()
        rule.lostFocus()
        rule.cameToTheFront()
        rule.lostFocus()

        assertEquals(false, hidesPage())
    }

    @Test
    fun `hides the page behind a permission question in recent apps`() {
        rule.askedForPermission()
        rule.leftTheFront()
        rule.lostFocus()
        rule.recentsAskedFor()
        rule.recentsWaitEnded()

        assertEquals(true, hidesPage())
    }
}
