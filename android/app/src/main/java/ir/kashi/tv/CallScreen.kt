package ir.kashi.tv

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** «به من زنگ بزن»: first whether it is meant, then whom it reached, and who calls. It never says that somebody knows of it who does not. */
@Composable internal fun CallScreen(parts: Kashi.Parts, c: Calling, onOver: () -> Unit) {
    val lately = remember { parts.care.called() }
    LaunchedEffect(c.step) {
        when (c.step) {
            Calling.Step.ASKS -> delay(120_000)
            // what cannot be sent in this time is said by then
            Calling.Step.SENDS -> delay(60_000)
            Calling.Step.TOLD -> delay(180_000)
            Calling.Step.ANSWERED -> { bell(2); delay(60_000) }
        }
        onOver()
    }
    Scaled {
        Column(Modifier.fillMaxSize().padding(horizontal = 96.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterVertically)) {
            when (c.step) {
                Calling.Step.ASKS -> {
                    Say(tx("بگویم به تو زنگ بزنند؟", "Shall I ask them to call you?"), 44, bold = true, center = true, lines = 2)
                    if (lately > 0) Say(Note.lasted(parts.clock.ms() - lately).let { tx("$it پیش هم گفتم.", "I also asked $it ago.") }, 22)
                    BigButton(tx("بله، بگو", "Yes, ask them")) { parts.box.call(c) }
                    BigButton(tx("نه", "No"), first = false, size = 24, onClick = onOver)
                }
                Calling.Step.SENDS -> Say(tx("دارم می‌گویم…", "Telling them…"), 44, bold = true, center = true)
                Calling.Step.TOLD -> key(c.step) {
                    Say(if (c.told.isNotEmpty()) tx("به ${names(c.told)} گفتم", "I told ${names(c.told)}") else tx("خبرم به گوشی‌ای نرسید", "It reached no phone"), 44, bold = true, center = true, lines = 2)
                    Say(if (c.told.isNotEmpty()) tx("کمی صبر کن تا زنگ بزنند.", "Wait a little for their call.")
                        else if (c.name.isNotEmpty()) tx("${c.name} تا کاشی را در گوشی باز نکند نمی‌بیند. اگر کار مهمی داری، خودت زنگ بزن.", "${c.name} will only see it on opening Kashi. If it’s important, call them yourself.")
                        else tx("تا کاشی را در گوشی باز نکنند نمی‌بینند. اگر کار مهمی داری، خودت زنگ بزن.", "They will only see it on opening Kashi. If it’s important, call them yourself."), 24, center = true, lines = 3)
                    BigButton(tx("باشه", "OK"), onClick = onOver)
                }
                Calling.Step.ANSWERED -> key(c.step) {
                    Say(tx("${names(c.told)} الان زنگ می‌زند.", "${names(c.told)} is calling now."), 44, bold = true, center = true, lines = 2)
                    BigButton(tx("باشه", "OK"), onClick = onOver)
                }
            }
        }
    }
}

/** «سارا», «سارا و صدرا», «سارا، صدرا و ۲ نفر دیگر». */
internal fun names(all: List<String>): String {
    val and = tx(" و ", " and "); val comma = tx("، ", ", ")
    return when {
        all.size < 2 -> all.joinToString()
        all.size < 4 -> all.dropLast(1).joinToString(comma) + and + all.last()
        else -> all.take(2).joinToString(comma) + and + tx("${Names.digits(all.size - 2)} نفر دیگر", "${Names.digits(all.size - 2)} others")
    }
}
