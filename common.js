// Popup ve ayarlar sayfasının ortak kullandığı yardımcılar.
//
// Hesaplar chrome.storage.local içinde saklanır: sadece bu bilgisayarda, bu Chrome
// profilinde durur; eklenti kaldırılırsa silinir. Kodun içinde hiçbir secret yoktur.
//
// İki saklama biçimi var, ikisi aynı anda kullanılmaz:
//   "accounts": ana şifre yoksa hesap listesi düz olarak durur.
//   "vault":    ana şifre varsa liste şifreli durur (PBKDF2-SHA256 + AES-GCM).
// Kilit açıkken türetilen anahtar chrome.storage.session'da tutulur: sadece bellekte durur,
// diske yazılmaz, tarayıcı kapanınca silinir ve içerik scriptleri/web siteleri erişemez.

const STORAGE_KEY = "accounts";
const VAULT_KEY = "vault";
const SESSION_KEY = "vaultKey";          // { key: base64 ham AES anahtarı, salt: hangi kasaya ait }
const EXPIRES_KEY = "vaultExpires";      // otomatik kilit zamanı (ms), yoksa tarayıcı kapanana kadar açık
const VAULT_ITERATIONS = 600000;
const MIN_MASTER_LENGTH = 8;
const DEFAULT_AUTO_LOCK = 15;            // dakika; 0 = sadece tarayıcı kapanınca
const AUTO_LOCK_CHOICES = [5, 15, 30, 60, 0];

class VaultLockedError extends Error {
    constructor() { super("Hesaplar kilitli."); }
}

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function deriveKey(password, salt, iterations, extractable = false) {
    const material = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        material,
        { name: "AES-GCM", length: 256 },
        extractable,
        ["encrypt", "decrypt"]
    );
}

async function encryptJson(key, value) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
    return { cipher: { name: "AES-GCM", iv: toBase64(iv) }, data: toBase64(data) };
}

async function decryptJson(key, { cipher, data }) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(cipher.iv) }, key, fromBase64(data));
    return JSON.parse(new TextDecoder().decode(plain));
}

// Kasanın şu anki durumu ve (kilit açıksa) anahtarı.
// state: "none" (ana şifre yok) | "locked" | "unlocked"
async function vaultContext() {
    const { [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY);
    if (!vault) return { state: "none" };

    const session = await chrome.storage.session.get([SESSION_KEY, EXPIRES_KEY]);
    const saved = session[SESSION_KEY];
    // Şifre başka sayfada değiştirildiyse eski anahtar geçersizdir
    if (!saved || saved.salt !== vault.kdf.salt) return { state: "locked", vault };
    if (session[EXPIRES_KEY] && Date.now() > session[EXPIRES_KEY]) {
        await lockVault();
        return { state: "locked", vault };
    }
    const key = await crypto.subtle.importKey("raw", fromBase64(saved.key), "AES-GCM", false, ["encrypt", "decrypt"]);
    return { state: "unlocked", vault, key };
}

async function vaultState() {
    return (await vaultContext()).state;
}

// Hesap listesini döndürür. Kasa kilitliyse VaultLockedError fırlatır.
async function loadAccounts() {
    const ctx = await vaultContext();
    if (ctx.state === "locked") throw new VaultLockedError();
    if (ctx.state === "unlocked") return decryptJson(ctx.key, ctx.vault);
    const data = await chrome.storage.local.get(STORAGE_KEY);
    return Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
}

async function saveAccounts(accounts) {
    const ctx = await vaultContext();
    if (ctx.state === "locked") throw new VaultLockedError();
    if (ctx.state === "none") return chrome.storage.local.set({ [STORAGE_KEY]: accounts });
    const encrypted = await encryptJson(ctx.key, accounts);
    await chrome.storage.local.set({ [VAULT_KEY]: { ...ctx.vault, ...encrypted } });
}

// Ana şifreden anahtar türetip kasayı yazar ve kilidi açık bırakır.
async function writeVault(password, accounts, autoLockMinutes) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(password, salt, VAULT_ITERATIONS, true);
    const vault = {
        version: 1,
        kdf: { name: "PBKDF2", hash: "SHA-256", iterations: VAULT_ITERATIONS, salt: toBase64(salt) },
        autoLockMinutes,
        ...(await encryptJson(key, accounts)),
    };
    await chrome.storage.local.set({ [VAULT_KEY]: vault });
    await rememberKey(key, vault);
}

async function rememberKey(key, vault) {
    const raw = await crypto.subtle.exportKey("raw", key);
    await chrome.storage.session.set({ [SESSION_KEY]: { key: toBase64(raw), salt: vault.kdf.salt } });
    await touchVault(vault);
}

// Şifreyi kasaya karşı dener; doğruysa çözülmüş listeyi döndürür.
async function openVault(vault, password) {
    const key = await deriveKey(password, fromBase64(vault.kdf.salt), vault.kdf.iterations, true);
    try {
        return { key, accounts: await decryptJson(key, vault) };
    } catch {
        throw new Error("Şifre yanlış.");
    }
}

function checkMasterPassword(password) {
    if (!password || password.length < MIN_MASTER_LENGTH) {
        throw new Error(`Ana şifre en az ${MIN_MASTER_LENGTH} karakter olmalı.`);
    }
}

async function unlockVault(password) {
    const { [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY);
    if (!vault) return;
    const { key } = await openVault(vault, password);
    await rememberKey(key, vault);
}

async function lockVault() {
    await chrome.storage.session.remove([SESSION_KEY, EXPIRES_KEY]);
}

// Ana şifreyi ilk kez belirler: düz listeyi şifreleyip düz kopyayı siler.
async function enableVault(password) {
    checkMasterPassword(password);
    const accounts = await loadAccounts();
    await writeVault(password, accounts, DEFAULT_AUTO_LOCK);
    await chrome.storage.local.remove(STORAGE_KEY);
}

async function changeVaultPassword(currentPassword, newPassword) {
    checkMasterPassword(newPassword);
    const { [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY);
    if (!vault) throw new Error("Ana şifre tanımlı değil.");
    const { accounts } = await openVault(vault, currentPassword);
    await writeVault(newPassword, accounts, vault.autoLockMinutes);
}

// Ana şifreyi kaldırır: liste yeniden düz olarak saklanır.
async function disableVault(password) {
    const { [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY);
    if (!vault) return;
    const { accounts } = await openVault(vault, password);
    await chrome.storage.local.set({ [STORAGE_KEY]: accounts });
    await chrome.storage.local.remove(VAULT_KEY);
    await lockVault();
}

async function setAutoLock(minutes) {
    const ctx = await vaultContext();
    if (ctx.state !== "unlocked") throw new VaultLockedError();
    const vault = { ...ctx.vault, autoLockMinutes: minutes };
    await chrome.storage.local.set({ [VAULT_KEY]: vault });
    await touchVault(vault);
}

// Kullanıcı eklentiyi kullandıkça otomatik kilit süresini yeniden başlatır.
async function touchVault(vault) {
    if (!vault) ({ [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY));
    if (!vault) return;
    const minutes = vault.autoLockMinutes ?? DEFAULT_AUTO_LOCK;
    if (minutes > 0) await chrome.storage.session.set({ [EXPIRES_KEY]: Date.now() + minutes * 60000 });
    else await chrome.storage.session.remove(EXPIRES_KEY);
}

// Hesaplar ya da kilit durumu (başka bir sayfada da olsa) değişince callback'i çağırır.
// Üst üste gelen değişiklikler sırayla, tek tek işlenir.
function watchAccounts(callback) {
    let running = false;
    let again = false;
    const run = async () => {
        if (running) { again = true; return; }
        running = true;
        try {
            do { again = false; await callback(); } while (again);
        } finally {
            running = false;
        }
    };
    // Şifre değişirken kasa ve anahtar iki ayrı yazmayla güncellenir; arada "kilitli"
    // görünmesin diye kısa bir süre bekleyip değişiklikleri birlikte işle.
    let timer = null;
    chrome.storage.onChanged.addListener((changes, area) => {
        if ((area === "local" && (changes[STORAGE_KEY] || changes[VAULT_KEY]))
            || (area === "session" && changes[SESSION_KEY])) {
            clearTimeout(timer);
            timer = setTimeout(run, 150);
        }
    });
    return run;
}

function makeTotp(account) {
    return new OTPAuth.TOTP({
        secret: OTPAuth.Secret.fromBase32(account.secret),
        digits: account.digits || 6,
        period: account.period || 30,
        algorithm: account.algorithm || "SHA1",
    });
}

// Kullanıcının girdiği secret'ı temizler ve doğrular.
// "jbsw y3dp-ehpk 3pxp" -> "JBSWY3DPEHPK3PXP". Geçersizse hata fırlatır.
function normalizeSecret(input) {
    const secret = input.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
    if (!secret) throw new Error("Secret boş olamaz.");
    if (!/^[A-Z2-7]+$/.test(secret)) {
        throw new Error("Secret sadece A-Z harfleri ve 2-7 rakamlarından oluşabilir.");
    }
    if (secret.length < 8) throw new Error("Secret çok kısa.");
    return secret;
}

// Secret alanına "otpauth://..." linki yapıştırıldıysa onu da kabul et.
// Dönen nesne: { secret, digits, period, algorithm, label? }
function parseSecretInput(input) {
    const trimmed = input.trim();
    if (trimmed.toLowerCase().startsWith("otpauth://")) {
        let otp;
        try {
            otp = OTPAuth.URI.parse(trimmed);
        } catch {
            throw new Error("otpauth:// linki okunamadı.");
        }
        if (!(otp instanceof OTPAuth.TOTP)) throw new Error("Sadece TOTP linkleri destekleniyor.");
        return {
            secret: otp.secret.base32,
            digits: otp.digits,
            period: otp.period,
            algorithm: otp.algorithm,
            label: [otp.issuer, otp.label].filter(Boolean).join(" "),
        };
    }
    return { secret: normalizeSecret(trimmed), digits: 6, period: 30, algorithm: "SHA1" };
}

// "123456" -> "123 456"
function formatCode(code) {
    return code.replace(/(\d{3})(?=\d)/g, "$1 ");
}

// ───────────── Görünüm (tema) ─────────────
// "system" | "light" | "dark". chrome.storage.local'da saklanır, böylece ayarlar sayfasında
// seçilen görünüm popup'ta da aynen kullanılır. localStorage'daki kopya sadece sayfa açılırken
// yanıp sönmeyi (flash) önlemek için.

const THEME_KEY = "theme";
const THEMES = ["system", "light", "dark"];

function applyTheme(mode) {
    const root = document.documentElement;
    if (mode === "light" || mode === "dark") root.setAttribute("data-theme", mode);
    else root.removeAttribute("data-theme");
    try { localStorage.setItem(THEME_KEY, mode); } catch {}
    document.dispatchEvent(new CustomEvent("themechange", { detail: mode }));
}

function saveTheme(mode) {
    applyTheme(mode);
    return chrome.storage.local.set({ [THEME_KEY]: mode });
}

function currentTheme() {
    return document.documentElement.getAttribute("data-theme") || "system";
}

async function setupTheme(toggleButtonId = "themeSwitch") {
    // 1) Önbellekten hemen uygula (yanıp sönme olmasın)
    try {
        const cached = localStorage.getItem(THEME_KEY);
        if (THEMES.includes(cached)) applyTheme(cached);
    } catch {}

    // 2) Asıl kaydı oku
    const data = await chrome.storage.local.get(THEME_KEY);
    applyTheme(THEMES.includes(data[THEME_KEY]) ? data[THEME_KEY] : "system");

    // 3) Başka sayfada değişirse burada da uygula
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes[THEME_KEY]) applyTheme(changes[THEME_KEY].newValue || "system");
    });

    // Popup'taki hızlı açık/koyu düğmesi
    document.getElementById(toggleButtonId)?.addEventListener("click", () => {
        const effective = currentTheme() === "system"
            ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
            : currentTheme();
        saveTheme(effective === "dark" ? "light" : "dark");
    });
}

// Popup'ta ekrandan okunan QR, ayarlar sayfasına bu anahtarla geçirilir.
// chrome.storage.session: sadece bellekte tutulur, tarayıcı kapanınca silinir.
const PENDING_QR_KEY = "pendingQr";
