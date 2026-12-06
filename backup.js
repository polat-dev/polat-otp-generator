// Hesapların şifreli yedek dosyası (dışa / içe aktarma).
//
// Şifreleme: Kullanıcının şifresinden PBKDF2-SHA256 (600.000 tur, rastgele salt) ile
// 256 bit anahtar türetilir, veri AES-GCM ile şifrelenir. Hepsi tarayıcının yerleşik
// Web Crypto API'si ile yapılır, dış kütüphane yok.
// Şifre yanlışsa veya dosya değiştirilmişse AES-GCM çözmeyi reddeder.

const BACKUP_FORMAT = "yds-otp-backup";
const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 600000;
const MIN_PASSWORD_LENGTH = 6;

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function deriveKey(password, salt, iterations) {
    const material = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

// Hesap listesini şifreli yedek dosyasının içeriğine (JSON metni) çevirir.
async function encryptBackup(accounts, password) {
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`);
    }
    const payload = accounts.map(({ label, secret, digits, period, algorithm }) =>
        ({ label, secret, digits, period, algorithm }));

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload))
    );

    return JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        createdAt: new Date().toISOString(),
        count: payload.length,
        kdf: { name: "PBKDF2", hash: "SHA-256", iterations: PBKDF2_ITERATIONS, salt: toBase64(salt) },
        cipher: { name: "AES-GCM", iv: toBase64(iv) },
        data: toBase64(ciphertext),
    }, null, 2);
}

// Dosya metnini okuyup biçimini kontrol eder (şifre sormadan önce).
function parseBackupFile(text) {
    let file;
    try {
        file = JSON.parse(text);
    } catch {
        throw new Error("Dosya okunamadı, geçerli bir yedek dosyası değil.");
    }
    if (file?.format !== BACKUP_FORMAT || !file.kdf || !file.cipher || !file.data) {
        throw new Error("Bu dosya bir OTP yedek dosyası değil.");
    }
    if (file.version > BACKUP_VERSION) {
        throw new Error("Bu yedek eklentinin daha yeni bir sürümüyle oluşturulmuş.");
    }
    return file;
}

// Şifreyi kullanarak yedeği çözer ve doğrulanmış hesap listesini döndürür.
async function decryptBackup(file, password) {
    const key = await deriveKey(password, fromBase64(file.kdf.salt), file.kdf.iterations);
    let plain;
    try {
        plain = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: fromBase64(file.cipher.iv) }, key, fromBase64(file.data)
        );
    } catch {
        throw new Error("Şifre yanlış veya dosya bozulmuş.");
    }

    const list = JSON.parse(new TextDecoder().decode(plain));
    if (!Array.isArray(list)) throw new Error("Yedek içeriği hatalı.");

    return list.map((a) => {
        const label = String(a.label || "").trim().slice(0, 40);
        if (!label) throw new Error("Yedekte adı olmayan bir hesap var.");
        return {
            label,
            secret: normalizeSecret(String(a.secret || "")),
            digits: a.digits || 6,
            period: a.period || 30,
            algorithm: a.algorithm || "SHA1",
        };
    });
}
