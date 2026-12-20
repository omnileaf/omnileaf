package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

private const val DP_TOLERANCE = 0.5f
private const val SPACING_TOLERANCE = 0.0001f

class LockCoverLookTest {
    @Test
    fun `spaces the icon, title, body and Unlock button 20, 12 and 24 dp apart`() {
        val gaps = listOf(LockCoverLook.ICON_TO_TITLE_DP, LockCoverLook.TITLE_TO_BODY_DP, LockCoverLook.BODY_TO_BUTTON_DP)

        assertEquals(listOf(20f, 12f, 24f), gaps)
    }

    @Test
    fun `sets a bold 22 sp title on 28 sp lines over a 16 sp body on 24 sp lines`() {
        val looks = listOf(LockCoverLook.title, LockCoverLook.body)

        assertEquals(
            listOf(
                TextLook(sizeSp = 22f, lineHeightSp = 28f, weight = 700, trackingSp = 0.5f),
                TextLook(sizeSp = 16f, lineHeightSp = 24f, weight = 400, trackingSp = 0.5f),
            ),
            looks,
        )
    }

    @Test
    fun `keeps the body within 320 dp and 32 dp from the screen's sides`() {
        val limits = listOf(LockCoverLook.BODY_MAX_WIDTH_DP, LockCoverLook.SIDE_PADDING_DP)

        assertEquals(listOf(320f, 32f), limits)
    }

    @Test
    fun `draws Unlock as a 56 dp pill with a 24 dp lock and a 16 sp medium label`() {
        val button =
            listOf(
                LockCoverLook.BUTTON_HEIGHT_DP,
                LockCoverLook.BUTTON_CORNER_DP * 2,
                LockCoverLook.BUTTON_SIDE_PADDING_DP,
                LockCoverLook.BUTTON_ICON_DP,
                LockCoverLook.BUTTON_ICON_GAP_DP,
            )

        assertEquals(listOf(56f, 56f, 24f, 24f, 8f), button)
        assertEquals(TextLook(sizeSp = 16f, lineHeightSp = 24f, weight = 500, trackingSp = 0.15f), LockCoverLook.unlockLabel)
    }

    @Test
    fun `rounds the 72 dp icon tile as the app icon's own tile is rounded`() {
        val appIcon = brandingTile()

        val expectedCornerDp = LockCoverLook.ICON_DP * appIcon.corner / appIcon.size

        assertEquals(72f, LockCoverLook.ICON_DP)
        assertEquals(expectedCornerDp, LockCoverLook.ICON_CORNER_DP, DP_TOLERANCE)
    }

    @Test
    fun `turns a tracking in sp into letter spacing in ems of the text size`() {
        val look = TextLook(sizeSp = 16f, lineHeightSp = 24f, weight = 500, trackingSp = 0.15f)

        assertEquals(0.009375f, look.letterSpacingEm, SPACING_TOLERANCE)
    }
}

private class BrandingTile(
    val size: Float,
    val corner: Float,
)

private fun brandingTile(): BrandingTile {
    val icon = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("../../../../../branding/icon.svg"))
    val tile = icon.getElementsByTagName("rect").item(0) as Element
    return BrandingTile(size = tile.getAttribute("width").toFloat(), corner = tile.getAttribute("rx").toFloat())
}
