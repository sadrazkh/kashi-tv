package ir.kashi.tv

import kotlinx.coroutines.flow.MutableStateFlow
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Kashi speaks Persian, and English where that is chosen: the TV has one language and every phone its own.
 * Each sentence stands beside its twin where it is said, tx("فارسی", "English"), and tests/words.js looks that none is alone.
 */
object Tongue {
    const val FA = "fa"
    const val EN = "en"
    val ALL = setOf(FA, EN)

    /** The TV's own; kept by Kashi.Parts. */
    val tv = MutableStateFlow(FA)
    /** The language of the phone that is being answered on this thread. */
    private val asker = ThreadLocal<String?>()
    /** Who listens to what is said on this thread ([both]). */
    private val ear = ThreadLocal<ConcurrentLinkedQueue<Words>?>()

    /** Whose turn it is on this thread, to hand on to another one that works for it. */
    val now: String? get() = asker.get()
    val english: Boolean get() = (asker.get() ?: tv.value) == EN

    /** [what] is said to somebody who speaks [language]; null: to who sits before the TV. */
    fun <T> speaking(language: String?, what: () -> T): T {
        val before = asker.get()
        asker.set(language)
        try { return what() } finally { asker.set(before) }
    }

    /** [what] for another thread that works for this one: in the same language, and heard by the same. */
    fun <T> handed(what: () -> T): () -> T {
        val who = asker.get(); val listens = ear.get()
        return { hearing(listens) { speaking(who, what) } }
    }

    /**
     * The sentence that [what] answers with, in both languages, for it to be kept. To do [what] once more in the other one would open the
     * thing twice: what is said meanwhile is listened to instead. Null: it answered with none.
     */
    fun both(what: () -> String?): Words? {
        val heard = ConcurrentLinkedQueue<Words>()
        val said = hearing(heard, what) ?: return null
        return heard.lastOrNull { it.fa == said || it.en == said } ?: Words(said, said)
    }

    /** A sentence was said, or came in both languages from elsewhere. */
    fun hears(fa: String, en: String) { ear.get()?.add(Words(fa, en)) }

    private fun <T> hearing(by: ConcurrentLinkedQueue<Words>?, what: () -> T): T {
        val before = ear.get()
        ear.set(by)
        try { return what() } finally { ear.set(before) }
    }
}

fun tx(fa: String, en: String): String { Tongue.hears(fa, en); return if (Tongue.english) en else fa }

/** What is kept longer than one answer: said in the language of whoever reads it, each time it is read. */
class Words(val fa: String, val en: String) {
    override fun toString(): String = tx(fa, en)
    override fun equals(other: Any?) = other is Words && other.fa == fa && other.en == en
    override fun hashCode() = 31 * fa.hashCode() + en.hashCode()
}
