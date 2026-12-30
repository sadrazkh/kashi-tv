package ir.kashi.tv

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** As the release's tag has it, whatever is written around it. */
internal fun tag(version: String) = "\u2066$version\u2069"

/** Which Kashi this is, in a corner of every home, on whatever drawing is behind it. */
@Composable internal fun VersionLabel(modifier: Modifier) =
    Text(tx("کاشی ${tag(BuildConfig.VERSION_NAME)}", "Kashi ${tag(BuildConfig.VERSION_NAME)}"), modifier.clip(TV_SHAPE).background(Color(0x99162135)).padding(horizontal = 10.dp, vertical = 1.dp),
        color = CREAM, fontSize = 14.sp, maxLines = 1, style = TextStyle(fontFamily = VAZIR, fontWeight = FontWeight.Medium))

/** In the place of the tiles: [version] is out, and is put on now or left for a day; or, when [going], how far it is. */
@Composable internal fun UpdateScreen(parts: Kashi.Parts, version: String, going: Boolean, notNow: () -> Unit) {
    val said by parts.box.installer.said.collectAsState()
    val own by parts.box.installer.own.collectAsState()
    val scope = rememberCoroutineScope()
    var trouble by remember { mutableStateOf<String?>(null) }
    var asking by remember { mutableStateOf(false) }
    // it may come at the very moment somebody presses OK on a tile: for a second there is nothing here to be pressed
    var ready by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(1_000); ready = true }
    // what it brings: a page of its own behind a button, for whoever wants to know
    val brings by parts.box.whatsNew.lines.collectAsState()
    var tells by remember { mutableStateOf(false) }
    BackHandler(tells && !going) { tells = false }
    val install = { if (ready && !asking) { asking = true; tells = false; scope.launch { trouble = withContext(Dispatchers.IO) { parts.box.update() }; asking = false } } }
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
        if (going) {
            Say(tx("کاشی دارد به‌روز می‌شود", "Kashi is being updated"), 38, bold = true)
            Say(fa(said?.toString().orEmpty()), 28, center = true)
            Say(tx("تا آماده شود می‌توانی تلویزیون ببینی. کاشی آخرش یک لحظه بسته می‌شود و خودش برمی‌گردد.", "You can watch TV until it is ready. At the end Kashi closes for a moment and comes back by itself."), 22, center = true)
            Spacer(Modifier.height(6.dp))
            if (ready) BigButton(tx("باشه", "OK"), onClick = notNow)
        } else if (tells) key("tells") {
            Say(tx("چی تازه شده؟", "What’s new?"), 34, bold = true)
            Column(Modifier.padding(bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) { for (l in brings) Say("•  $l", 23) }
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                BigButton(tx("نصب کن", "Install"), onClick = install)
                BigButton(tx("برگشت", "Back"), first = false) { tells = false }
            }
        } else key("asks") {
            Say(tx("نسخه‌ی ${tag(version)} کاشی آمده", "Kashi ${tag(version)} is out"), 38, bold = true)
            Say(tx("الان ${tag(BuildConfig.VERSION_NAME)} را داری", "You have ${tag(BuildConfig.VERSION_NAME)} now"), 20)
            Say(trouble ?: if (own == Installer.Own.STOPPED) said?.toString().orEmpty() else tx("الان نصب شود؟ دو سه دقیقه طول می‌کشد و چیزی از تنظیم‌ها عوض نمی‌شود.", "Install it now? It takes two or three minutes and changes none of your settings."), 24, center = true)
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                BigButton(if (asking) tx("یک لحظه…", "One moment…") else tx("نصب کن", "Install"), first = ready, onClick = install)
                BigButton(tx("بعداً", "Later"), first = false) { if (ready) notNow() }
                if (brings.isNotEmpty()) BigButton(tx("چی تازه شده؟", "What’s new?"), first = false) { if (ready && !asking) tells = true }
            }
        }
    }
}
