package ir.kashi.tv

import android.net.wifi.WifiConfiguration
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WifiTest {
    private fun seen(ssid: String, dbm: Int, caps: String = "[WPA2-PSK-CCMP][ESS]") = WifiNets.Seen(ssid, caps, dbm)

    /** As Android's own InformationElementUtilTest has them, from 9 to 14. */
    @Test fun howANetIsLocked() {
        for (c in listOf("[WPA2-PSK-CCMP][ESS]", "[WPA-PSK-CCMP+TKIP][WPA2-PSK-CCMP+TKIP][RSN-PSK-CCMP+TKIP]", "[WPA2-PSK-CCMP][RSN-PSK+SAE-CCMP]", "[WPA-PSK-CCMP+TKIP][WPS]"))
            assertEquals(c, WifiConfiguration.SECURITY_TYPE_PSK, WifiNets.kind(c))
        for (c in listOf("[RSN-SAE+FT/SAE-CCMP]", "[RSN-SAE+SAE_EXT_KEY-CCMP]")) assertEquals(c, WifiConfiguration.SECURITY_TYPE_SAE, WifiNets.kind(c))
        for (c in listOf("", "[ESS]", "[ESS][WPS]", "[RSN-OWE_TRANSITION-CCMP][ESS]")) assertEquals(c, WifiConfiguration.SECURITY_TYPE_OPEN, WifiNets.kind(c))
        assertEquals(WifiConfiguration.SECURITY_TYPE_OWE, WifiNets.kind("[RSN-OWE-CCMP]"))
        for (c in listOf("[WPA2-EAP/SHA1-CCMP+TKIP][RSN-EAP/SHA1-CCMP+TKIP][MFPR]", "[WEP][ESS]", "[RSN-?-CCMP+TKIP]", "[WAPI-WAPI-PSK-SMS4]")) assertNull(c, WifiNets.kind(c))
    }

    @Test fun eachNetOnceTheStrongestFirst() {
        val a = WifiNets.list(listOf(seen("خانه", -80), seen("", -30), seen("Cafe", -70, "[ESS]"), seen("خانه", -50), seen("\u0000\u0000", -30), seen("\uFFFD", -30),
            seen("Office", -20, "[WPA2-EAP-CCMP][ESS]"), seen("<unknown ssid>", -30)), setOf("خانه" to true, "Cafe" to true))
        assertEquals(2, a.length())
        val home = a.getJSONObject(0); val cafe = a.getJSONObject(1)
        assertEquals("خانه", home.getString("ssid")); assertEquals(4, home.getInt("level")); assertTrue(home.getBoolean("lock")); assertTrue(home.getBoolean("known"))
        // one of this name that had a password is not this one
        assertEquals("Cafe", cafe.getString("ssid")); assertEquals(2, cafe.getInt("level")); assertFalse(cafe.getBoolean("lock")); assertFalse(cafe.getBoolean("known"))
    }

    @Test fun levels() = assertEquals(listOf(0, 0, 0, 1, 2, 3, 4, 4), listOf(-120, -100, -89, -88, -77, -66, -55, -20).map { WifiNets.level(it) })

    @Test fun namesAndPasswords() {
        assertEquals("a\"b", WifiNets.name("\"a\"b\""))
        for (n in listOf(null, "", "\"", "\"\"", "<unknown ssid>", "d8aed8a7")) assertEquals("", WifiNets.name(n))
        assertEquals("\"12345678\"", WifiNets.key("۱۲۳۴٥٦۷8"))
        assertEquals("\"it's \$(me)\"", WifiNets.key("it's \$(me)"))
        assertEquals("ab".repeat(32), WifiNets.key("ab".repeat(32)))
    }

    /** The question goes to the shell user's helper as one line of its input, and is in no command. */
    @Test fun nothingInANameOrAPasswordIsMoreThanThat() {
        assertTrue(WifiNets.fits("x'; reboot; '", "`reboot` \$(reboot) \" \\ |"))
        for ((ssid, pass) in listOf("a\nb" to "", "a" to "1234567\n{\"ssid\":\"b\"}", "a\u0000" to "", "a" to "\u007f", "" to "12345678", "ا".repeat(17) to "")) assertFalse(ssid, WifiNets.fits(ssid, pass))
        val q = JSONObject().put("ssid", "x'; reboot; '").put("pass", "\"\\ \u2028").toString()
        assertFalse(q.contains('\n')); assertEquals("\"\\ \u2028", JSONObject(q).getString("pass"))
    }
}
