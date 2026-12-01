package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

private val HANDED =
    LockWords(
        title = "Omnileaf is locked",
        body = "Unlock to open your library.",
        unlock = "Unlock",
        prompt = "Unlock Omnileaf",
        turnedOff = "App lock was turned off because this phone has no screen lock.",
    )

class LockWordsTest {
    @Test
    fun `takes words that fill every line of the lock screen`() {
        assertEquals(true, HANDED.isComplete)
    }

    @Test
    fun `turns down words with a blank line`() {
        val blanks =
            listOf(
                HANDED.copy(title = ""),
                HANDED.copy(prompt = "  "),
                HANDED.copy(turnedOff = ""),
            ).map { it.isComplete }

        assertEquals(listOf(false, false, false), blanks)
    }

    @Test
    fun `shows the same built-in words on the lock screen`() {
        val strings = builtInStrings()

        val words =
            LockWords(
                title = strings.getValue("app_lock_locked_title"),
                body = strings.getValue("app_lock_locked_body"),
                unlock = strings.getValue("app_lock_unlock"),
                prompt = strings.getValue("app_lock_unlock_prompt"),
                turnedOff = strings.getValue("app_lock_turned_off_no_screen_lock"),
            )

        assertEquals(HANDED, words)
    }
}

private fun builtInStrings(): Map<String, String> {
    val document = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("src/main/res/values/strings.xml"))
    val strings = document.getElementsByTagName("string")
    return (0 until strings.length)
        .map { strings.item(it) as Element }
        .associate { it.getAttribute("name") to it.textContent }
}
