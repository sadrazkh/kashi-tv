package ir.kashi.standin;

import android.app.Activity;
import android.content.Intent;
import android.net.VpnService;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;

/** Another app's VPN, leading nowhere and for this app alone. It lasts until Android gives its place to another, or its app is ended. */
public class Tunnel extends VpnService {
    private ParcelFileDescriptor line;

    @Override public int onStartCommand(Intent i, int flags, int id) {
        try {
            line = new Builder().setSession("stand-in").addAddress("10.98.0.2", 32).addRoute("10.98.0.0", 24).addAllowedApplication(getPackageName()).establish();
        } catch (Exception e) { line = null; }
        if (line == null) stopSelf();
        return START_NOT_STICKY;
    }

    @Override public void onRevoke() { try { line.close(); } catch (Exception e) { } super.onRevoke(); }

    /** Its app's screen, which may start it. */
    public static class On extends Activity {
        @Override protected void onCreate(Bundle b) {
            super.onCreate(b);
            if (VpnService.prepare(this) == null) startService(new Intent(this, Tunnel.class));
        }
    }
}
