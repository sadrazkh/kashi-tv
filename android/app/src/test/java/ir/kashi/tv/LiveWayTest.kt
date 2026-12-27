package ir.kashi.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.net.Authenticator
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI

class LiveWayTest {
    private val here = InetAddress.getByAddress("127.0.0.1", byteArrayOf(127, 0, 0, 1))

    @Test fun theDoorIsReadAsItWasWritten() {
        val d = LiveWay.Door.of(LiveWay.Door(30808, "ab", "cd").toString() + "\n")!!
        assertEquals("30808 ab cd", d.toString())
        for (bad in listOf(null, "", "30808", "x ab cd", "0 ab cd", "70000 ab cd", "1 2 3 4")) assertNull(bad, LiveWay.Door.of(bad))
    }

    @Test fun aChannelGoesThroughTheVpnWhileItIsOn() {
        var door: LiveWay.Door? = null
        val ways = LiveWay.Ways({ door?.toString() })
        assertEquals(listOf(Proxy.NO_PROXY), ways.select(URI("https://example.com/live.m3u8")))
        door = LiveWay.Door(30808, "ab", "cd")
        val w = ways.select(URI("https://example.com/live.m3u8"))
        assertEquals("and past it by no means", listOf(Proxy.Type.SOCKS), w.map { it.type() })
        assertEquals(30808, (w[0].address() as InetSocketAddress).port)
        // the socket to the door itself asks too, and must not be led to it again
        for (own in listOf("socket://127.0.0.1:30808", "socket://example.com:443", "http://localhost:8765/"))
            assertEquals(own, listOf(Proxy.NO_PROXY), ways.select(URI(own)))
    }

    @Test fun aChannelOpenedWhileTheVpnComesUpWaitsForIt() {
        val said = ArrayDeque(listOf(LiveWay.WAIT, LiveWay.WAIT, "30808 ab cd"))
        assertEquals(Proxy.Type.SOCKS, LiveWay.Ways({ if (said.size > 1) said.removeFirst() else said.first() }).select(URI("https://example.com/a")).single().type())
        assertNull(LiveWay.Door.of(LiveWay.WAIT))
        // a VPN that never comes up does not keep the TV waiting for ever, and one turned off meanwhile not at all
        assertEquals(listOf(Proxy.NO_PROXY), LiveWay.Ways({ LiveWay.WAIT }, 300).select(URI("https://example.com/a")))
        var asks = 0
        assertEquals(listOf(Proxy.NO_PROXY), LiveWay.Ways({ if (asks++ == 0) LiveWay.WAIT else null }).select(URI("https://example.com/a")))
        assertEquals(2, asks)
    }

    @Test fun thePasswordIsForTheDoorAlone() {
        Authenticator.setDefault(LiveWay.Answer { LiveWay.Door(30808, "ab", "cd") })
        try {
            fun ask(port: Int, protocol: String, at: InetAddress = here) = Authenticator.requestPasswordAuthentication(at.hostAddress, at, port, protocol, "", null)
            assertEquals("ab cd", ask(30808, "SOCKS5").let { it.userName + " " + String(it.password) })
            assertNull(ask(30809, "SOCKS5"))
            assertNull(ask(30808, "http"))
            assertNull(ask(30808, "SOCKS5", InetAddress.getByAddress(byteArrayOf(10, 0, 0, 2))))
        } finally { Authenticator.setDefault(null) }
    }

    @Test fun theFirstHomeHasTheLiveTvAndTheFilms() {
        val home = Tile.firstHome(listOf("com.a" to "YouTube", "com.b" to "فیلیمو", "com.c" to "نماوا", "com.d" to "تلوبیون", LiveWay.PKG to "کاشی لایو"))
        assertEquals(Tile.MAX, home.size)
        assertEquals(listOf("com.a", "com.b", "com.c", LiveWay.PKG, Tile.FILMS), home.map { it.target })
        assertEquals(8, home[3].symbol)
        assertEquals(home.size, home.map { it.color }.toSet().size)
        assertEquals(2, Tile.firstHome(emptyList()).size)
    }
}
