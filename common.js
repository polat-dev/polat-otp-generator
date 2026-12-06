// Popup ve ayarlar sayfasının ortak kullandığı yardımcılar.
//
// Hesaplar chrome.storage.local içinde saklanır: sadece bu bilgisayarda, bu Chrome
// profilinde durur; eklenti kaldırılırsa silinir. Kodun içinde hiçbir secret yoktur.

const STORAGE_KEY = "accounts";

async function loadAccounts() {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    return Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
}

function saveAccounts(accounts) {
    return chrome.storage.local.set({ [STORAGE_KEY]: accounts });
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
