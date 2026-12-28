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

/** In the place of the tiles, once after each start: what is missing for Kashi to be there after the next one, and the press that gives it. */
@Composable internal fun HomeQuestion(wish: HomeKeeper.Wish, yes: () -> Unit, later: () -> Unit) {
    val trouble by Kashi.homeTrouble.collectAsState()
    val home = wish == HomeKeeper.Wish.HOME
    // it may come at the very moment somebody presses OK on a tile: for a second there is nothing here to be pressed
    var ready by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(1_000); ready = true }
    Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
        Say(if (home) "کاشی صفحه‌ی اصلی این باکس باشد؟" else "کاشی بعد از روشن شدن خودش بیاید؟", 38, bold = true, center = true)
        Say(trouble ?: if (home) "بعد از هر روشن شدن همین صفحه می‌آید و دکمه‌ی خانه هم به همین‌جا می‌رسد. تلویزیون یک بار می‌پرسد: «کاشی» را انتخاب کن و تأیید کن."
            else "این باکس اول صفحه‌ی خودش را نشان می‌دهد. کاشی برای آمدن روی آن یک اجازه می‌خواهد: در صفحه‌ی بعد «کاشی» را روشن کن و با دکمه‌ی برگشت بیا همین‌جا.", 24, center = true)
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            BigButton("بله", first = ready) { if (ready) yes() }
            BigButton("بعداً", first = false) { if (ready) later() }
        }
    }
}
