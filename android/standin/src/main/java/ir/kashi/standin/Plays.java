package ir.kashi.standin;

import android.app.Activity;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.TextView;

/** A film, as far as others can tell: its session has a title, a length and a place, and does what it is told. The second one does not say what it takes, as many TV apps do not. Asked for with "hangs", it hangs once it is left, as YouTube for TV does at times: its process stays, and nothing opened in it shows itself. */
public class Plays extends Activity {
    private MediaSession session;
    private int film = 1;
    private boolean on;
    private long at, since;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        TextView t = new TextView(this);
        t.setText("A film");
        setContentView(t);
        session = new MediaSession(this, "stand-in");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { tell(true, place()); }
            @Override public void onPause() { tell(false, place()); }
            @Override public void onSeekTo(long to) { tell(on, to); }
            @Override public void onSkipToNext() { film++; tell(on, 0); }
        });
        tell(true, 600_000);
        session.setActive(true);
    }

    private long place() { return on ? at + SystemClock.elapsedRealtime() - since : at; }

    private void tell(boolean on, long at) {
        this.on = on; this.at = at; since = SystemClock.elapsedRealtime();
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, "Film " + film)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "Somebody").putLong(MediaMetadata.METADATA_KEY_DURATION, 3_600_000).build());
        session.setPlaybackState(new PlaybackState.Builder().setState(on ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, at, 1)
            .setActions(film > 1 ? 0 : PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_SKIP_TO_NEXT).build());
    }

    @Override protected void onStop() {
        tell(false, place()); super.onStop();
        if (getIntent().getBooleanExtra("hangs", false)) { finish(); while (true) SystemClock.sleep(60_000); }
    }
    @Override protected void onDestroy() { session.release(); super.onDestroy(); }
}
