package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element
import java.io.DataInputStream
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

private const val RESOURCES = "src/main/res"
private const val ADAPTIVE_LAYER_DP = 108
private const val COVER_BACKGROUND = "ic_launcher_background"
private const val COVER_FOREGROUND = "ic_launcher_foreground"
private const val PNG_WIDTH_OFFSET = 16

private val DENSITY_SCALES =
    mapOf(
        "mipmap-mdpi" to 1.0,
        "mipmap-hdpi" to 1.5,
        "mipmap-xhdpi" to 2.0,
        "mipmap-xxhdpi" to 3.0,
        "mipmap-xxxhdpi" to 4.0,
    )

class LockCoverIconTest {
    @Test
    fun `draws the same background and foreground layers as the launcher icon`() {
        val launcher = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("$RESOURCES/mipmap-anydpi/ic_launcher.xml"))

        val layers = listOf("background", "foreground").map { layerDrawable(launcher.getElementsByTagName(it).item(0) as Element) }

        assertEquals(listOf("@mipmap/$COVER_BACKGROUND", "@mipmap/$COVER_FOREGROUND"), layers)
    }

    @Test
    fun `finds both layers as 108 dp bitmaps at every density`() {
        val expected = DENSITY_SCALES.mapValues { (_, scale) -> (ADAPTIVE_LAYER_DP * scale).toInt() }

        val sizes =
            listOf(COVER_BACKGROUND, COVER_FOREGROUND).map { layer ->
                DENSITY_SCALES.keys.associateWith { folder -> pngWidth(File("$RESOURCES/$folder/$layer.png")) }
            }

        assertEquals(listOf(expected, expected), sizes)
    }
}

private fun layerDrawable(layer: Element): String = layer.getAttribute("android:drawable")

private fun pngWidth(png: File): Int =
    DataInputStream(png.inputStream()).use {
        it.skipBytes(PNG_WIDTH_OFFSET)
        it.readInt()
    }
