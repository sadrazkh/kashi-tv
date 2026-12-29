package ir.kashi.tv

import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.GeneralSecurityException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * The lock on a backup. What is written goes through it in records of a megabyte, each sealed with AES-256-GCM by a key made of
 * the code (PBKDF2-HMAC-SHA256). A record's nonce is its number; sealed along with it are the file's head, that number and whether
 * it is the last one, so nothing can be cut off, put elsewhere or added. The salt, and with it the key, is another one in each file.
 *
 *     KASHI, format (1) | rounds (4) | salt (16) | the records, each 16 bytes longer than what is in it
 */
object BackupFile {
    const val FORMAT = 1
    const val ROUNDS = 600_000
    /** What a stranger's file may ask of the box. */
    private const val MOST_ROUNDS = 3_000_000
    const val DIGITS = 16
    const val RECORD = 1 shl 20
    const val TAG = 16
    private const val SALT = 16
    private val MAGIC = "KASHI".toByteArray()
    val HEAD = MAGIC.size + 1 + 4 + SALT

    /** Said to the user. */
    class Trouble(val said: Words) : Exception() { override val message: String get() = said.toString() }
    val NOT_ONE = Words("این فایل پشتیبان کاشی نیست", "This file is not a Kashi backup")
    val CODE = Words("کد شانزده رقم است", "The code has sixteen digits")
    val WRONG = Words("این کد به این فایل نمی‌خورد. دوباره نگاهش کن؛ اگر درست است، فایل سالم نیست.", "This code doesn’t fit this file. Look at it again; if it is right, the file is damaged.")
    val BROKEN = Words("این فایل سالم نیست. اگر پشتیبان دیگری داری، آن را انتخاب کن.", "This file is damaged. If you have another backup, choose that one.")
    val NEWER = Words("این پشتیبان از نسخه‌ی تازه‌تری است. اول کاشی این باکس را به‌روز کن، بعد دوباره بیاورش.", "This backup is from a newer version. Update Kashi on this box first, then bring it again.")

    fun newCode(random: SecureRandom = SecureRandom()): String = List(DIGITS) { random.nextInt(10) }.joinToString("")

    /** As it was typed: with spaces, in Persian, Arabic or Latin digits. */
    fun digits(typed: String): String = typed.filter(Char::isDigit).map { Character.digit(it, 10) }.joinToString("")

    private class Lock(code: String, private val head: ByteArray) {
        private val key = PBEKeySpec(code.toCharArray(), head.copyOfRange(HEAD - SALT, HEAD), ByteBuffer.wrap(head).getInt(MAGIC.size + 1), 256)
            .let { SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(it).encoded, "AES") }
        private val cipher = Cipher.getInstance("AES/GCM/NoPadding")

        fun turn(mode: Int, n: Int, last: Boolean, b: ByteArray, size: Int): ByteArray {
            cipher.init(mode, key, GCMParameterSpec(TAG * 8, ByteBuffer.allocate(12).putInt(8, n).array()))
            cipher.updateAAD(head)
            cipher.updateAAD(ByteBuffer.allocate(5).putInt(n).put((if (last) 1 else 0).toByte()).array())
            return cipher.doFinal(b, 0, size)
        }
    }

    /** Closed, it is whole. */
    class Out(private val to: OutputStream, code: String) : OutputStream() {
        private val head = ByteBuffer.allocate(HEAD).put(MAGIC).put(FORMAT.toByte()).putInt(ROUNDS).put(ByteArray(SALT).also(SecureRandom()::nextBytes)).array()
        private val lock = Lock(code, head)
        private val b = ByteArray(RECORD)
        private var at = 0
        private var n = 0

        init { to.write(head) }

        override fun write(one: Int) = write(byteArrayOf(one.toByte()), 0, 1)
        override fun write(from: ByteArray, off: Int, len: Int) {
            var i = off
            while (i < off + len) {
                if (at == RECORD) seal(false)                   // only now it is known not to be the last one
                val k = minOf(off + len - i, RECORD - at)
                System.arraycopy(from, i, b, at, k)
                at += k; i += k
            }
        }
        private fun seal(last: Boolean) { to.write(lock.turn(Cipher.ENCRYPT_MODE, n++, last, b, at)); at = 0 }
        override fun close() { seal(true); to.close() }
    }

    /** [size]: of the whole file. Throws a [Trouble], and gives out nothing of a record that is not as it was written. */
    class In(private val from: InputStream, size: Long, code: String) : InputStream() {
        private val lock: Lock
        private val sealed = ByteArray(RECORD + TAG)
        private var left = size - HEAD
        private var b = ByteArray(0)
        private var at = 0
        private var n = 0

        init {
            val head = ByteArray(HEAD)
            if (left < TAG || !fill(head, HEAD) || MAGIC.indices.any { head[it] != MAGIC[it] }) throw Trouble(NOT_ONE)
            when (head[MAGIC.size].toInt() and 255) { FORMAT -> {}; 0 -> throw Trouble(NOT_ONE); else -> throw Trouble(NEWER) }
            if (ByteBuffer.wrap(head).getInt(MAGIC.size + 1) !in ROUNDS..MOST_ROUNDS) throw Trouble(BROKEN)
            if (code.length != DIGITS) throw Trouble(CODE)
            lock = Lock(code, head)
            next()
        }

        private fun fill(b: ByteArray, size: Int): Boolean {
            var i = 0
            while (i < size) { val k = from.read(b, i, size - i); if (k < 0) return false; i += k }
            return true
        }

        private fun next(): Boolean {
            if (left == 0L) return false
            val size = minOf(left, sealed.size.toLong()).toInt()
            left -= size
            b = try { if (size >= TAG && fill(sealed, size)) lock.turn(Cipher.DECRYPT_MODE, n, left == 0L, sealed, size) else null } catch (e: GeneralSecurityException) { null }
                ?: throw Trouble(if (n == 0) WRONG else BROKEN)
            n++; at = 0
            return true
        }

        override fun read(): Int { val one = ByteArray(1); return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 255 }
        override fun read(to: ByteArray, off: Int, len: Int): Int {
            while (at == b.size) if (!next()) return -1
            val k = minOf(len, b.size - at)
            System.arraycopy(b, at, to, off, k)
            at += k
            return k
        }
    }
}
