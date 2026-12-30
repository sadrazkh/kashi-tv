package ir.kashi.tv

import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.Locale

/** What a file is and what to call it, by its name alone: Android's own list misses half of these. */
object Names {
    const val FOLDER = "folder"
    const val VIDEO = "video"
    const val SOUND = "sound"
    const val PICTURE = "picture"
    const val APP = "app"
    const val SUB = "sub"
    const val OTHER = "other"

    private val KINDS = mapOf(
        VIDEO to "mkv mp4 m4v avi mov webm ts m2ts mts mpg mpeg vob flv wmv asf 3gp ogv divx rmvb rm",
        SOUND to "mp3 m4a aac ogg oga opus flac wav wma mka ac3 dts amr",
        PICTURE to "jpg jpeg png webp gif bmp heic heif",
        APP to "apk", SUB to "srt vtt ass ssa").flatMap { (kind, all) -> all.split(' ').map { it to kind } }.toMap()

    fun ending(name: String) = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
    fun kind(name: String): String = KINDS[ending(name)] ?: OTHER
    fun plays(name: String): Boolean = kind(name).let { it == VIDEO || it == SOUND }
    /** Without its ending, where that is one of the above. */
    fun stem(name: String): String = if (kind(name) == OTHER) name else name.substringBeforeLast('.')

    private val EPISODE = Regex("(?:^|\\W)s(\\d{1,2})[ .]?e(\\d{1,3})(?:\\W|$)", RegexOption.IGNORE_CASE)
    private val YEAR = Regex("(?<!\\d)(19[2-9]\\d|20[0-4]\\d)(?!\\d|p)")
    /** From the first of these on a name speaks of the file, not of the film. */
    private val ABOUT = Regex("(?<![\\p{L}\\d])(\\d{3,4}p|4k|uhd|[xh] ?26[45]|hevc|avc|10bit|blu-?ray|bd-?rip|br-?rip|web-?dl|web-?rip|hd-?rip|hdtv|hdcam|dvd-?rip|dvdscr|remux|proper|extended|unrated|dubbed|dual audio|softsub|hardsub|farsi|yify|yts)(?![\\p{L}\\d])", RegexOption.IGNORE_CASE)

    /** "The.Matrix.1999.1080p.BluRay.x264.mkv" → "The Matrix (1999)"; "Show.S01E02.720p.mkv" → "Show · فصل ۱ قسمت ۲", "Show · Season 1 Episode 2". */
    fun title(name: String): String {
        val whole = stem(name)
        var s = bare(whole)
        EPISODE.find(s)?.let { m ->
            val show = show(s, m)
            return (if (show.isEmpty()) "" else "$show · ") + tx("فصل ${digits(m.groupValues[1].toInt())} قسمت ${digits(m.groupValues[2].toInt())}", "Season ${digits(m.groupValues[1].toInt())} Episode ${digits(m.groupValues[2].toInt())}")
        }
        ABOUT.find(s)?.let { if (it.range.first > 0) s = s.substring(0, it.range.first) }
        YEAR.findAll(s).lastOrNull { it.range.first > 0 }?.let { y -> s = tidy(s.substring(0, y.range.first)) + " (" + y.value + ")" }
        return tidy(s).ifEmpty { whole }.take(120)
    }

    /** "Show.S01E02.720p.mkv" → ("Show", 1, 2); null: it is no part of a series. */
    fun episode(name: String): Triple<String, Int, Int>? {
        val s = bare(stem(name)); val m = EPISODE.find(s) ?: return null
        return Triple(show(s, m).take(120), m.groupValues[1].toInt(), m.groupValues[2].toInt())
    }

    private fun tidy(t: String) = t.trim(' ', '-', '.', '،', ',') // fa
    /** What stands before the episode, without its year. */
    private fun show(s: String, m: MatchResult) = tidy(s.substring(0, m.range.first)).let { t -> YEAR.findAll(t).lastOrNull { it.range.first > 0 }?.let { tidy(t.substring(0, it.range.first)) } ?: t }
    /** With blanks between its words, and without the site it is from. */
    private fun bare(whole: String): String {
        var s = whole.replace(Regex("^\\W*(www\\.[\\w-]+\\.\\w{2,4}|[\\w-]+\\.(com|net|org|ir))[\\s_)\\]-]+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\[[^\\]]*\\]|\\{[^}]*\\}"), " ")
        if (' ' !in s.trim()) s = s.replace('.', ' ')
        return s.replace('_', ' ').replace(Regex("[()]"), " ").replace(Regex("\\s+"), " ").trim(' ', '-', '.')
    }

    /** A name a file can have on any of the box's places, a flash's FAT too; [none], where nothing of it is left. */
    fun safe(name: String, none: String = "film"): String {
        val n = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}\\u202A-\\u202E\\u2066-\\u2069]"), " ").replace(Regex("\\s+"), " ").trim(' ', '.')
        var end = ending(n).let { if (it.length in 1..5) ".$it" else "" }
        if (n.length <= end.length) end = ""
        // FAT and ext4 take 255: of letters the one, of bytes the other
        var stem = n.dropLast(end.length)
        while ((stem + end).toByteArray().size > 200) stem = stem.dropLast(1)
        return (stem.trimEnd(' ', '.') + end).ifEmpty { none }
    }

    /** What is kept ([Words]) with a number, a size or a name in it: each language says those its own way. */
    fun both(say: () -> String): Words = Words(Tongue.speaking(Tongue.FA, say), Tongue.speaking(Tongue.EN, say))

    fun digits(n: Number): String = digits(n.toString())
    fun digits(s: String): String = if (Tongue.english) s else s.map { if (it in '0'..'9') '۰' + (it - '0') else it }.joinToString("") // fa

    /** As a person says it: «۲٫۱ گیگ», «۷۰۰ مگ»; "2.1 GB", "700 MB". */
    fun size(bytes: Long): String =
        if (bytes >= 1_000_000_000) digits(String.format(Locale.ROOT, "%.1f", bytes / 1e9).removeSuffix(".0")).replace(".", tx("٫", ".")) + tx(" گیگ", " GB")
        else if (bytes in 1 until 1_000_000) digits((bytes + 999) / 1000) + tx(" کیلوبایت", " KB")
        else digits(maxOf(bytes, 0) / 1_000_000) + tx(" مگ", " MB")

    /** ۱:۰۲:۰۳ or ۲:۰۳; 1:02:03 or 2:03. */
    fun time(ms: Long): String {
        val s = maxOf(ms, 0) / 1000
        return digits(if (s >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) else String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60))
    }

    /** Episode 2 before episode 10. */
    val ORDER = Comparator<String> { a, b ->
        var i = 0; var j = 0
        while (i < a.length && j < b.length) {
            if (a[i].isDigit() && b[j].isDigit()) {
                val x = a.substring(i).takeWhile { it.isDigit() }; val y = b.substring(j).takeWhile { it.isDigit() }
                val c = x.toBigInteger().compareTo(y.toBigInteger())
                if (c != 0) return@Comparator c
                i += x.length; j += y.length
            } else {
                val c = a[i].lowercaseChar().compareTo(b[j].lowercaseChar())
                if (c != 0) return@Comparator c
                i++; j++
            }
        }
        (a.length - i) - (b.length - j)
    }

    /** Subtitles come in what Windows wrote Persian in, more often than not. */
    fun words(b: ByteArray): String {
        fun starts(vararg x: Int) = b.size >= x.size && x.indices.all { b[it] == x[it].toByte() }
        return when {
            starts(0xEF, 0xBB, 0xBF) -> String(b, 3, b.size - 3, Charsets.UTF_8)
            starts(0xFF, 0xFE) -> String(b, 2, b.size - 2, Charsets.UTF_16LE)
            starts(0xFE, 0xFF) -> String(b, 2, b.size - 2, Charsets.UTF_16BE)
            else -> try {
                Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(b)).toString()
            } catch (e: java.nio.charset.CharacterCodingException) { String(b, Charset.forName("windows-1256")) }
        }
    }
}
