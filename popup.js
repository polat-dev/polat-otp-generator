// Hesaplar ayarlar sayfasından eklenir ve chrome.storage.local'da saklanır (bkz. common.js).

const WARN_AT = 5;            // son kaç saniyede kırmızıya dönsün
const RING_LENGTH = 94.25;    // 2 * π * r (r = 15)

document.addEventListener("DOMContentLoaded", async () => {
    setupTheme();

    const list = document.getElementById("otpList");
    const template = document.getElementById("otpTemplate");
    const emptyState = document.getElementById("emptyState");
    const footerHint = document.getElementById("footerHint");
    const emptyText = document.getElementById("emptyText");
    const addFirst = document.getElementById("addFirst");

    const openSettings = () => chrome.runtime.openOptionsPage();
    document.getElementById("openSettings").addEventListener("click", openSettings);
    addFirst.addEventListener("click", openSettings);
    document.getElementById("scanQr").addEventListener("click", scanScreenQr);

    let cards = [];

    function build(accounts) {
        list.replaceChildren();
        cards = [];

        const visible = accounts.filter((a) => !a.hidden);
        for (const account of visible) {
            let totp;
            try {
                totp = makeTotp(account);
            } catch (err) {
                console.error(`"${account.label}" için secret hatalı:`, err);
                continue;
            }

            const el = template.content.firstElementChild.cloneNode(true);
            el.querySelector(".label").textContent = account.label;

            const card = {
                el,
                totp,
                codeEl: el.querySelector(".code"),
                secondsEl: el.querySelector(".seconds"),
                ringEl: el.querySelector(".ring"),
                code: "",
                lastCounter: -1,
            };

            el.addEventListener("click", () => copyCode(card));
            list.appendChild(el);
            cards.push(card);
        }

        const empty = cards.length === 0;
        const allHidden = empty && accounts.length > 0;
        emptyText.textContent = allHidden
            ? "Tüm hesaplar gizli. Ayarlardan popup'ta görünecekleri seçebilirsiniz."
            : "Henüz hesap eklenmemiş.";
        addFirst.textContent = allHidden ? "Ayarları aç" : "Hesap ekle";
        emptyState.classList.toggle("hidden", !empty);
        list.classList.toggle("hidden", empty);
        footerHint.classList.toggle("hidden", empty);
        tick();
    }

    function tick() {
        const now = Date.now() / 1000;

        for (const card of cards) {
            const period = card.totp.period;
            const counter = Math.floor(now / period);
            const secondsLeft = period - Math.floor(now % period);

            // Periyot değiştiyse kodu yenile (saniye atlansa bile kaçırmaz)
            const refresh = counter !== card.lastCounter;
            card.lastCounter = counter;

            if (refresh) {
                card.code = card.totp.generate();
                card.codeEl.textContent = formatCode(card.code);
            }
            card.secondsEl.textContent = secondsLeft;
            card.el.classList.toggle("expiring", secondsLeft <= WARN_AT);

            // Yeni periyotta halka geriye doğru animasyon yapmasın
            card.ringEl.style.transition = refresh ? "none" : "";
            card.ringEl.style.strokeDashoffset = RING_LENGTH * (1 - secondsLeft / period);
        }
    }

    // ───────────── Ana şifre kilidi ─────────────

    const lockScreen = document.getElementById("lockScreen");
    const unlockInput = document.getElementById("unlockInput");
    const unlockError = document.getElementById("unlockError");
    const unlockBtn = document.getElementById("unlockBtn");
    const lockNow = document.getElementById("lockNow");
    let state = "none";

    function showLocked(locked) {
        lockScreen.classList.toggle("hidden", !locked);
        lockNow.classList.toggle("hidden", state !== "unlocked");
        if (locked) {
            build([]);
            [emptyState, list, footerHint].forEach((el) => el.classList.add("hidden"));
            unlockInput.focus();
        }
    }

    // Hesaplar ya da kilit durumu değişince (ayarlar sayfasında da olsa) yeniden çiz
    const refresh = watchAccounts(async () => {
        state = await vaultState();
        if (state === "locked") return showLocked(true);
        showLocked(false);
        try {
            build(await loadAccounts());
        } catch (err) {
            if (err instanceof VaultLockedError) { state = "locked"; showLocked(true); }
            else throw err;
        }
    });

    lockScreen.addEventListener("submit", async (e) => {
        e.preventDefault();
        unlockError.classList.add("hidden");
        unlockBtn.disabled = true;
        unlockBtn.textContent = "Açılıyor…";
        try {
            await unlockVault(unlockInput.value);
            unlockInput.value = "";
        } catch (err) {
            unlockError.textContent = err.message;
            unlockError.classList.remove("hidden");
            unlockInput.select();
        } finally {
            unlockBtn.disabled = false;
            unlockBtn.textContent = "Kilidi aç";
        }
    });

    lockNow.addEventListener("click", () => lockVault());

    await refresh();
    if (state === "unlocked") touchVault(); // popup açıldı: otomatik kilit süresi baştan başlasın

    let ticks = 0;
    setInterval(() => {
        tick();
        // Otomatik kilit zamanı geldiyse kilitle (vaultState süresi geçmiş anahtarı siler)
        if (state === "unlocked" && ++ticks % 5 === 0) vaultState();
    }, 1000);
});

async function copyCode(card) {
    if (!card.code) return;
    touchVault();
    try {
        await navigator.clipboard.writeText(card.code);
        card.el.classList.add("is-copied");
        clearTimeout(card.copyTimer);
        card.copyTimer = setTimeout(() => card.el.classList.remove("is-copied"), 1200);
    } catch (err) {
        console.error("Kopyalama başarısız:", err);
    }
}

// Açık sekmenin ekran görüntüsünü alıp içindeki QR kodu okur, ardından ayarlar sayfasında
// hesabı ekletir. Ekran görüntüsü için "activeTab" izni yeterli: kullanıcı eklenti
// simgesine tıkladığında sadece o sekme için geçici izin verilir.
async function scanScreenQr() {
    const btn = document.getElementById("scanQr");
    btn.disabled = true;
    showScanStatus("Ekran taranıyor…");
    try {
        await loadQrLibraries();
        let screenshot;
        try {
            screenshot = await chrome.tabs.captureVisibleTab({ format: "png" });
        } catch {
            throw new Error("Bu sayfanın ekran görüntüsü alınamıyor (Chrome'un kendi sayfaları desteklenmez).");
        }
        const text = await readQrText(screenshot);
        if (!text) throw new Error("Ekranda QR kod bulunamadı. QR'ın tamamen göründüğünden emin olun.");
        const parsed = parseOtpQr(text);
        await chrome.storage.session.set({ [PENDING_QR_KEY]: parsed });
        await chrome.runtime.openOptionsPage();
        window.close();
    } catch (err) {
        showScanStatus(err.message, true);
    } finally {
        btn.disabled = false;
    }
}

// QR kütüphanesi büyük (~250 KB); sadece tarama yapılınca yükle
function loadQrLibraries() {
    if (window.jsQR && window.readQrText) return Promise.resolve();
    const load = (src) => new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.onload = resolve;
        s.onerror = () => reject(new Error("QR okuyucu yüklenemedi."));
        document.head.appendChild(s);
    });
    return load("vendor/jsQR.js").then(() => load("qr.js"));
}

function showScanStatus(message, isError = false) {
    const el = document.getElementById("scanStatus");
    el.textContent = message;
    el.classList.toggle("is-error", isError);
    el.classList.remove("hidden");
}
