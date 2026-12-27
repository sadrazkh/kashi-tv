package ir.kashi.tv

import com.irnetfree.vpn.vpn.ConnState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.net.Authenticator
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URL
import javax.net.ssl.HttpsURLConnection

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
        assertEquals(Proxy.NO_PROXY, ways.of(URL("https://example.com/live.m3u8")))
        door = LiveWay.Door(30808, "ab", "cd")
        val w = ways.of(URL("https://example.com/live.m3u8"))
        assertEquals(Proxy.Type.SOCKS, w.type())
        assertEquals(30808, (w.address() as InetSocketAddress).port)
        assertEquals(Proxy.NO_PROXY, ways.of(URL("http://localhost:8765/")))
    }

    @Test fun aChannelOpenedWhileTheVpnComesUpWaitsForIt() {
        val a = URL("https://example.com/a")
        val said = ArrayDeque(listOf(LiveWay.WAIT, LiveWay.WAIT, "30808 ab cd"))
        assertEquals(Proxy.Type.SOCKS, LiveWay.Ways({ if (said.size > 1) said.removeFirst() else said.first() }).of(a).type())
        assertNull(LiveWay.Door.of(LiveWay.WAIT))
        // a VPN that does not come up keeps nobody waiting for ever, and nothing goes past it; one turned off meanwhile is not waited for
        assertEquals(LiveWay.SHUT, (LiveWay.Ways({ LiveWay.WAIT }, 300).of(a).address() as InetSocketAddress).port)
        var asks = 0
        assertEquals(Proxy.NO_PROXY, LiveWay.Ways({ if (asks++ == 0) LiveWay.WAIT else null }).of(a))
        assertEquals(2, asks)
    }

    @Test fun nothingButAVpnThatIsOffLeavesTheWayOpen() {
        val door = LiveWay.Door(30808, "ab", "cd")
        assertNull(LiveWay.now(ConnState.DISCONNECTED, null) { true })
        assertEquals("30808 ab cd", LiveWay.now(ConnState.CONNECTED, door) { true })
        assertEquals("it is putting itself right", LiveWay.WAIT, LiveWay.now(ConnState.CONNECTED, null) { true })
        assertEquals(LiveWay.WAIT, LiveWay.now(ConnState.CONNECTING, door) { false })
        assertEquals("it keeps the other apps in, too", LiveWay.WAIT, LiveWay.now(ConnState.ERROR, null) { true })
        assertNull("and here it does not", LiveWay.now(ConnState.ERROR, null) { false })
    }

    @Test fun everyConnectionIsToldItsWayAndKeepsItsAddress() {
        val asked = mutableListOf<String?>()
        val through = LiveWay.Through(LiveWay.Ways({ asked += "asked"; null }))
        for (a in listOf("https://example.com:8443/a/b.m3u8?x=1&y=%20#z", "http://example.com", "https://u:p@example.com/?q")) {
            val c = URL(null, a, through.createURLStreamHandler(a.substringBefore(':'))).openConnection()      // nothing is sent yet
            assertEquals(a, c.url.toString())
            assertEquals(a.startsWith("https"), c is HttpsURLConnection)
        }
        assertEquals(3, asked.size)
        assertEquals(443, URL(null, "https://example.com/", through.createURLStreamHandler("https")).defaultPort)
        assertNull(through.createURLStreamHandler("file"))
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
