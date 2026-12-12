package com.example.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts third-party API keys at rest using Android Keystore AES-256-GCM.
 * Keys never leave the device in plaintext, are never stored in Firestore,
 * and are masked before display.
 */
class SecureKeyVault(context: Context) {

    private val appContext = context.applicationContext
    private val prefs by lazy {
        appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    fun saveSecret(providerId: String, rawSecret: String): String {
        val trimmed = rawSecret.trim()
        require(trimmed.isNotBlank()) { "API key cannot be blank." }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(trimmed.toByteArray(Charsets.UTF_8))
        val encodedIv = Base64.encodeToString(iv, Base64.NO_WRAP)
        val encodedCipher = Base64.encodeToString(ciphertext, Base64.NO_WRAP)
        prefs.edit().putString("secret_$providerId", "$encodedIv:$encodedCipher").apply()
        return maskSecret(trimmed)
    }

    fun getSecret(providerId: String): String? {
        val stored = prefs.getString("secret_$providerId", null) ?: return null
        val parts = stored.split(":")
        if (parts.size != 2) return null
        return try {
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    fun deleteSecret(providerId: String) {
        prefs.edit().remove("secret_$providerId").apply()
    }

    fun hasSecret(providerId: String): Boolean = !getSecret(providerId).isNullOrBlank()

    fun resolveSecret(providerId: String, providerType: String): String? {
        val vaultKey = getSecret(providerId)
        if (!vaultKey.isNullOrBlank()) return vaultKey
        return buildConfigSecretFor(providerType)
    }

    companion object {
        private const val PREFS_NAME = "pitchiq_encrypted_secrets"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "pitchiq_provider_aes_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"

        fun buildConfigSecretFor(providerType: String): String? {
            val raw = when (providerType.uppercase()) {
                "OPENROUTER" -> com.example.BuildConfig.OPENROUTER_API_KEY
                "FOOTBALL_DATA" -> com.example.BuildConfig.FOOTBALL_DATA_API_KEY
                "API_FOOTBALL" -> com.example.BuildConfig.API_FOOTBALL_KEY
                "THE_ODDS_API" -> com.example.BuildConfig.THE_ODDS_API_KEY
                else -> ""
            }.trim()
            if (raw.isBlank() || raw.startsWith("MY_") || raw.startsWith("YOUR_")) return null
            return raw
        }

        fun maskSecret(raw: String): String {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return "unconfigured"
            if (trimmed.length <= 8) return "••••${trimmed.takeLast(2)}"
            return "${trimmed.take(4)}••••${trimmed.takeLast(4)}"
        }
    }
}
