package ir.kashi.standin;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;

/** A sign-in page: a QR code, whose rows come one after another as 0 and 1 in "rows". "moves": something beside it never rests. "plays": it has a sound, a silent one. */
public class SignIn extends Activity {
    private AudioTrack sound;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        String rows = getIntent().getStringExtra("rows");
        int n = (int) Math.sqrt(rows.length());
        boolean moves = getIntent().getBooleanExtra("moves", false);
        setContentView(new View(this) {
            private final Paint p = new Paint();
            @Override protected void onDraw(Canvas c) {
                float u = getHeight() * .3f / n, left = getWidth() * .6f, top = getHeight() * .3f;
                c.drawColor(0xff20242b);
                p.setColor(0xffffffff);
                c.drawRect(left - 4 * u, top - 4 * u, left + (n + 4) * u, top + (n + 4) * u, p);
                p.setColor(0xff000000);
                for (int i = 0; i < n * n; i++) if (rows.charAt(i) == '1') {
                    float x = left + i % n * u, y = top + i / n * u;
                    c.drawRect(x, y, x + u, y + u, p);
                }
                if (!moves) return;
                p.setColor(0xfff0b23e);
                c.drawCircle(getWidth() * (.1f + .3f * (SystemClock.uptimeMillis() % 2000) / 2000), getHeight() * .5f, 40, p);
                postInvalidateDelayed(40);
            }
        });
        if (!getIntent().getBooleanExtra("plays", false)) return;
        short[] silence = new short[8000];
        sound = new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
            .setAudioFormat(new AudioFormat.Builder().setSampleRate(8000).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(silence.length * 2).build();
        sound.write(silence, 0, silence.length);
        sound.setLoopPoints(0, silence.length, -1);
        sound.play();
    }

    @Override protected void onDestroy() {
        if (sound != null) sound.release();
        super.onDestroy();
    }
}
