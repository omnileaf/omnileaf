package app.omnileaf

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException
import java.time.Duration
import java.util.concurrent.CountDownLatch

class PanelPickTest {
    private fun pick(listedName: () -> String?) = TimedSteps().panelPick(MemoryDocument(), { true }, listedName, Duration.ofMillis(50))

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
    fun aDocumentWhoseNameCannotBeReadIsStillPicked() {
        assertPicked(null, pick { throw IOException("offline") })
    }
}
