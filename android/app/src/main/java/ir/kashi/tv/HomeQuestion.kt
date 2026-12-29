package ir.kashi.tv

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** What Android's own lists and questions call Kashi, whichever language the TV speaks (strings.xml). */
internal const val APP_NAME = "کاشی"  // fa

/** In the place of the tiles, once after each start: what is missing for Kashi to be there after the next one, and the press that gives it. */
@Composable internal fun HomeQuestion(wish: HomeKeeper.Wish, yes: () -> Unit, later: () -> Unit) {
    val trouble by Kashi.homeTrouble.collectAsState()
    val home = wish == HomeKeeper.Wish.HOME
    // it may come at the very moment somebody presses OK on a tile: for a second there is nothing here to be pressed
    var ready by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(1_000); ready = true }
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
        Say(if (home) tx("کاشی صفحه‌ی اصلی این باکس باشد؟", "Make Kashi this box's home screen?") else tx("کاشی بعد از روشن شدن خودش بیاید؟", "Should Kashi come up by itself when the box is turned on?"), 38, bold = true, center = true)
        Say(trouble?.toString() ?: if (home) tx("بعد از هر روشن شدن همین صفحه می‌آید و دکمه‌ی خانه هم به همین‌جا می‌رسد. تلویزیون یک بار می‌پرسد: «$APP_NAME» را انتخاب کن و تأیید کن.",
                "This screen then comes up each time the box is turned on, and the Home button leads here too. The TV asks once: choose “$APP_NAME” (Kashi) and confirm.")
            else tx("این باکس اول صفحه‌ی خودش را نشان می‌دهد. کاشی برای آمدن روی آن یک اجازه می‌خواهد: در صفحه‌ی بعد «$APP_NAME» را روشن کن و با دکمه‌ی برگشت بیا همین‌جا.",
                "This box shows its own screen first. To come over it Kashi needs a permission: on the next page turn on “$APP_NAME” (Kashi) and come back here with the Back button."), 24, center = true)
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            BigButton(tx("بله", "Yes"), first = ready) { if (ready) yes() }
            BigButton(tx("بعداً", "Later"), first = false) { if (ready) later() }
        }
    }
}
