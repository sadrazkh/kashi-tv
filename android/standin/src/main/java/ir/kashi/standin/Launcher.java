package ir.kashi.standin;

import android.app.Activity;
import android.content.ComponentName;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.widget.TextView;

/** The launcher of a cheap box: an app like any other, not ranked above them as the one of these emulators is. It is one from its first opening on. */
public class Launcher extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        TextView t = new TextView(this);
        t.setText("The box's own home");
        setContentView(t);
        getPackageManager().setComponentEnabledSetting(new ComponentName(this, "ir.kashi.standin.Home"), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
    }
}
