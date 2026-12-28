package app.omnileaf.folderaccess

import java.io.PushbackInputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.time.Duration

internal const val GIVEN_UP_AFTER_MS = 300

private class SocketExchange(
    private val socket: Socket,
) : Exchange {
    init {
        socket.tcpNoDelay = true
    }

    override val questions = socket.getOutputStream()
    override val answers = PushbackInputStream(socket.getInputStream())

    override fun hasSpoken(): Boolean {
        val patience = socket.soTimeout
        socket.soTimeout = 1
        return try {
            answers.read().let { if (it >= 0) answers.unread(it) }
            true
        } catch (_: SocketTimeoutException) {
            false
        } finally {
            socket.soTimeout = patience
        }
    }

    override fun <T> waitingUpTo(
        limit: Duration,
        step: () -> T,
    ): T {
        val patience = socket.soTimeout
        socket.soTimeout = Math.toIntExact(limit.toMillis())
        return try {
            step()
        } finally {
            socket.soTimeout = patience
        }
    }

    /** As often as it is asked to, like the sockets of Linux. */
    override fun stopAsking() {
        if (!socket.isOutputShutdown) socket.shutdownOutput()
    }

    override fun hangUp() {
        socket.shutdownInput()
        stopAsking()
    }

    override fun close() = socket.close()
}

/** The app's end, which gives up on a silent helper after a while, and the helper's, which waits for as long as it takes. */
internal fun exchangePair(givenUpAfterMs: Int = GIVEN_UP_AFTER_MS): Pair<Exchange, Exchange> =
    ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
        val ours = Socket(server.inetAddress, server.localPort).apply { soTimeout = givenUpAfterMs }
        SocketExchange(ours) to SocketExchange(server.accept())
    }
