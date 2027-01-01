package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException
import java.time.Duration
import java.util.concurrent.CountDownLatch

class PanelPickTest {
    private fun pick(
        limit: Duration = Duration.ofMillis(50),
        listedName: () -> String?,
    ) = TimedSteps().panelPick(MemoryDocument(), { true }, listedName, limit)

    private fun assertPicked(
        name: String?,
        pick: PanelPick?,
    ) {
        assertEquals(PickedPanel.Made::class.java, pick?.panel?.javaClass)
        assertEquals(name, pick?.name)
    }

    @Test
    fun aPickedDocumentCarriesTheNameItsProviderListsItUnder() {
        val pick = TimedSteps().panelPick(MemoryDocument(), { true }, { "Panel (1).png" })

        assertPicked("Panel (1).png", pick)
    }

    @Test
    fun aDocumentWhoseNameNeverComesIsStillPicked() {
        val never = CountDownLatch(1)

        val pick =
            pick {
                never.await()
                "too late"
            }
        never.countDown()

        assertPicked(null, pick)
    }

    @Test
    fun aNameThatDidNotComeInTimeIsAskedForOnceMore() {
        val isSaved = CountDownLatch(1)

        val pick =
            pick(Duration.ofSeconds(1)) {
                isSaved.await()
                "Panel.png"
            }
        isSaved.countDown()

        assertPicked(null, pick)
        assertEquals("Panel.png", pick?.lateName())
    }

    @Test
    fun aNameThatNeverComesIsGivenUpOnTheSecondTimeToo() {
        val never = CountDownLatch(1)

        val pick =
            pick {
                never.await()
                "too late"
            }
        val late = pick?.lateName()
        never.countDown()

        assertEquals(null, late)
    }

    @Test
    fun aNameThatCameIsNotAskedForAgain() {
        var asked = 0

        val pick =
            TimedSteps().panelPick(MemoryDocument(), { true }, {
                asked++
                "Panel.png"
            })

        assertEquals("Panel.png", pick?.lateName())
        assertEquals(1, asked)
    }

    @Test
    fun aDocumentWhoseNameCannotBeReadIsStillPicked() {
        assertPicked(null, pick { throw IOException("offline") })
    }
}
