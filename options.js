document.addEventListener("DOMContentLoaded", async () => {
    setupTheme();
    setupThemePicker();
    document.getElementById("version").textContent = "v" + chrome.runtime.getManifest().version;

    const form = document.getElementById("accountForm");
    const formPanel = document.getElementById("formPanel");
    const labelInput = document.getElementById("labelInput");
    const secretInput = document.getElementById("secretInput");
    const formTitle = document.getElementById("formTitle");
    const formError = document.getElementById("formError");
    const submitBtn = document.getElementById("submitBtn");
    const cancelBtn = document.getElementById("cancelEdit");
    const secretHint = document.getElementById("secretHint");
    const list = document.getElementById("accountList");
    const emptyNote = document.getElementById("emptyNote");
    const count = document.getElementById("count");
    const rowTemplate = document.getElementById("rowTemplate");

    // Şifre penceresinin formu hiçbir durumda sayfayı yeniden yüklemesin
    document.getElementById("passwordForm").addEventListener("submit", (e) => e.preventDefault());

    let accounts = [];
    let editingId = null;
    let justAddedId = null;

    document.getElementById("toggleSecret").addEventListener("click", () => {
        secretInput.type = secretInput.type === "password" ? "text" : "password";
    });

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        hideError();

        const label = labelInput.value.trim();
        const secretRaw = secretInput.value;

        let parsed;
        try {
            if (editingId && !secretRaw.trim()) {
                parsed = null; // düzenlemede secret boş bırakıldıysa eskisi kalsın
            } else {
                parsed = parseSecretInput(secretRaw);
            }
        } catch (err) {
            return showError(err.message, secretInput);
        }

        const finalLabel = label || parsed?.label || "";
        if (!finalLabel) return showError("Hesap adı boş olamaz.", labelInput);

        const duplicateName = accounts.some(
            (a) => a.id !== editingId && a.label.toLocaleLowerCase("tr") === finalLabel.toLocaleLowerCase("tr")
        );
        if (duplicateName) return showError("Bu isimde bir hesap zaten var.", labelInput);

        if (parsed) {
            const sameSecret = accounts.find((a) => a.id !== editingId && a.secret === parsed.secret);
            if (sameSecret && !confirm(`Bu secret "${sameSecret.label}" hesabında da kullanılıyor, iki hesap aynı kodu gösterecek. Yine de kaydedilsin mi?`)) {
                return;
            }
        }

        if (editingId) {
            accounts = accounts.map((a) => {
                if (a.id !== editingId) return a;
                const { label: _ignored, ...otp } = parsed || {};
                return { ...a, ...otp, label: finalLabel };
            });
            await saveAccounts(accounts);
            resetForm();
            render();
        } else {
            await addAccount(finalLabel, parsed);
            resetForm();
        }
    });

    async function addAccount(label, parsed) {
        const { label: _ignored, ...otp } = parsed;
        const account = { id: crypto.randomUUID(), label, ...otp };
        accounts = [...accounts, account];
        justAddedId = account.id;
        await saveAccounts(accounts);
        render();
        list.querySelector(`[data-id="${account.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return account;
    }

    cancelBtn.addEventListener("click", () => {
        resetForm();
        render();
    });

    list.addEventListener("change", async (e) => {
        if (e.target.dataset.action !== "visible") return;
        const id = e.target.closest(".row").dataset.id;
        accounts = accounts.map((a) => (a.id === id ? { ...a, hidden: !e.target.checked } : a));
        await saveAccounts(accounts);
        render();
    });

    list.addEventListener("click", async (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn) return;
        const id = btn.closest(".row").dataset.id;
        const index = accounts.findIndex((a) => a.id === id);
        const account = accounts[index];

        switch (btn.dataset.action) {
            case "up":
            case "down": {
                const target = btn.dataset.action === "up" ? index - 1 : index + 1;
                if (target < 0 || target >= accounts.length) return;
                const next = [...accounts];
                [next[index], next[target]] = [next[target], next[index]];
                accounts = next;
                await saveAccounts(accounts);
                render();
                break;
            }
            case "edit":
                editingId = id;
                labelInput.value = account.label;
                secretInput.value = secretForEditing(account);
                secretInput.type = "text"; // düzenlerken secret açıkça görünsün
                formTitle.textContent = `Düzenle: ${account.label}`;
                submitBtn.textContent = "Kaydet";
                cancelBtn.classList.remove("hidden");
                formPanel.classList.add("is-editing");
                secretHint.textContent = "Mevcut secret gösteriliyor. Değiştirmeyecekseniz olduğu gibi bırakın.";
                hideError();
                render();
                labelInput.focus();
                form.scrollIntoView({ behavior: "smooth", block: "start" });
                break;
            case "delete":
                if (!confirm(`"${account.label}" silinsin mi? Bu işlem geri alınamaz.`)) return;
                accounts = accounts.filter((a) => a.id !== id);
                if (editingId === id) resetForm();
                await saveAccounts(accounts);
                render();
                break;
        }
    });

    function render() {
        list.replaceChildren();
        const visible = accounts.filter((a) => !a.hidden).length;
        count.textContent = !accounts.length ? "" : visible === accounts.length ? accounts.length : `${visible}/${accounts.length}`;
        count.title = "Popup'ta görünen / toplam";
        emptyNote.classList.toggle("hidden", accounts.length > 0);

        accounts.forEach((account, i) => {
            const row = rowTemplate.content.firstElementChild.cloneNode(true);
            row.dataset.id = account.id;
            row.classList.toggle("editing", account.id === editingId);
            row.classList.toggle("is-hidden", !!account.hidden);
            row.classList.toggle("just-added", account.id === justAddedId);
            row.querySelector('[data-action="visible"]').checked = !account.hidden;
            row.querySelector(".row-label").textContent = account.label;
            row.querySelector(".row-meta").textContent = "••••" + account.secret.slice(-4);
            row.querySelector('[data-action="up"]').disabled = i === 0;
            row.querySelector('[data-action="down"]').disabled = i === accounts.length - 1;
            list.appendChild(row);
        });
        justAddedId = null;
        updateCodes();
    }

    // Listede güncel kodu ve kalan süreyi göster; secret'ın doğru girildiğini kontrol etmek için faydalı
    function updateCodes() {
        const now = Date.now() / 1000;
        for (const row of list.children) {
            const account = accounts.find((a) => a.id === row.dataset.id);
            const codeEl = row.querySelector(".row-code");
            const ring = row.querySelector(".ring");
            try {
                const totp = makeTotp(account);
                const secondsLeft = totp.period - Math.floor(now % totp.period);
                codeEl.textContent = formatCode(totp.generate());
                row.classList.toggle("expiring", secondsLeft <= 5);
                // Yeni periyotta halka geriye doğru animasyon yapmasın
                ring.style.transition = secondsLeft === totp.period ? "none" : "";
                ring.style.strokeDashoffset = 94.25 * (1 - secondsLeft / totp.period);
            } catch {
                codeEl.textContent = "Hatalı";
            }
        }
    }

    function resetForm() {
        editingId = null;
        form.reset();
        secretInput.type = "password";
        secretInput.placeholder = "JBSW Y3DP EHPK 3PXP veya otpauth://";
        formTitle.textContent = "Hesap ekle";
        submitBtn.textContent = "Ekle";
        cancelBtn.classList.add("hidden");
        formPanel.classList.remove("is-editing");
        secretHint.textContent = "Boşluk ve tireler otomatik temizlenir.";
        hideError();
    }

    function showError(message, field) {
        formError.textContent = message;
        formError.classList.remove("hidden");
        field?.focus();
    }

    function hideError() {
        formError.classList.add("hidden");
    }

    // ───────────── QR koddan ekleme ─────────────

    const qrDrop = document.getElementById("qrDrop");
    const qrFile = document.getElementById("qrFile");
    const qrStatus = document.getElementById("qrStatus");

    qrDrop.addEventListener("click", () => {
        qrFile.value = "";
        qrFile.click();
    });
    qrFile.addEventListener("change", () => qrFile.files[0] && handleQrImage(qrFile.files[0]));

    qrDrop.addEventListener("dragover", (e) => {
        e.preventDefault();
        qrDrop.classList.add("is-over");
    });
    qrDrop.addEventListener("dragleave", () => qrDrop.classList.remove("is-over"));
    qrDrop.addEventListener("drop", (e) => {
        e.preventDefault();
        qrDrop.classList.remove("is-over");
        const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
        if (file) handleQrImage(file);
        else showQrStatus("Lütfen bir resim dosyası bırakın.", true);
    });

    // Sayfanın herhangi bir yerinde Ctrl+V / Cmd+V ile yapıştırılan ekran görüntüsü
    document.addEventListener("paste", (e) => {
        const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
        if (!item) return; // metin yapıştırılıyorsa karışma
        e.preventDefault();
        handleQrImage(item.getAsFile());
    });

    async function handleQrImage(blob) {
        hideQrStatus();
        qrDrop.classList.add("is-busy");
        try {
            const parsed = parseOtpQr(await readQrText(blob));
            await addFromQr(parsed);
        } catch (err) {
            showQrStatus(err.message, true);
        } finally {
            qrDrop.classList.remove("is-busy");
        }
    }

    // QR'dan gelen hesabı doğrudan ekler. İsim boşsa, isim ya da secret zaten varsa
    // formu doldurup kullanıcıya bırakır.
    async function addFromQr(parsed) {
        const label = (parsed.label || "").trim().slice(0, 40);
        const sameSecret = accounts.find((a) => a.secret === parsed.secret);
        if (sameSecret) {
            return showQrStatus(`Bu hesap zaten ekli: "${sameSecret.label}".`, true);
        }
        const nameTaken = accounts.some((a) => a.label.toLocaleLowerCase("tr") === label.toLocaleLowerCase("tr"));

        if (!label || nameTaken) {
            resetForm();
            labelInput.value = label;
            // otpauth linki olarak yaz ki basamak/süre gibi ayarlar kaybolmasın
            secretInput.value = new OTPAuth.TOTP({
                secret: OTPAuth.Secret.fromBase32(parsed.secret),
                digits: parsed.digits, period: parsed.period, algorithm: parsed.algorithm,
            }).toString();
            showQrStatus(label
                ? `QR okundu ama "${label}" adında bir hesap zaten var. Farklı bir ad yazıp Ekle'ye basın.`
                : "QR okundu. Hesap için bir ad yazıp Ekle'ye basın.");
            labelInput.select();
            labelInput.focus();
            return;
        }

        await addAccount(label, parsed);
        showQrStatus(`"${label}" eklendi. Adını değiştirmek için kalem simgesini kullanabilirsiniz.`);
    }

    function showQrStatus(message, isError = false) {
        qrStatus.textContent = message;
        qrStatus.classList.toggle("is-error", isError);
        qrStatus.classList.remove("hidden");
    }

    function hideQrStatus() {
        qrStatus.classList.add("hidden");
    }

    // Popup'taki "Ekrandaki QR'ı tara" ile okunmuş bir hesap varsa ekle (kilit açıkken)
    async function addPendingQr() {
        const pending = await chrome.storage.session.get(PENDING_QR_KEY);
        if (!pending[PENDING_QR_KEY]) return;
        await chrome.storage.session.remove(PENDING_QR_KEY);
        await addFromQr(pending[PENDING_QR_KEY]);
    }

    // ───────────── Yedekleme: dışa / içe aktar ─────────────

    const exportBtn = document.getElementById("exportBtn");
    const importBtn = document.getElementById("importBtn");
    const importFile = document.getElementById("importFile");
    const backupStatus = document.getElementById("backupStatus");
    const backupDialog = document.getElementById("backupDialog");

    document.getElementById("backupOpen").addEventListener("click", () => {
        hideStatus();
        backupDialog.showModal();
        document.activeElement?.blur(); // açılınca kapatma düğmesinde odak halkası görünmesin
    });
    document.getElementById("backupClose").addEventListener("click", () => backupDialog.close());
    // Pencerenin dışına (karartılmış alana) tıklayınca kapansın
    backupDialog.addEventListener("click", (e) => {
        if (e.target !== backupDialog) return;
        const r = backupDialog.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) backupDialog.close();
    });

    exportBtn.addEventListener("click", async () => {
        hideStatus();
        if (!accounts.length) return showStatus("Dışa aktarılacak hesap yok.", true);

        await askPassword({
            title: "Dışa aktar",
            text: `${accounts.length} hesap şifreli bir dosyaya kaydedilecek. İçe aktarırken bu şifre sorulacak; unutulursa dosya açılamaz.`,
            submitLabel: "Şifrele ve indir",
            confirm: true,
            onSubmit: async (password) => {
                const content = await encryptBackup(accounts, password);
                downloadFile(content, `otp-yedek-${new Date().toISOString().slice(0, 10)}.json`);
                showStatus(`${accounts.length} hesap şifreli olarak dışa aktarıldı.`);
            },
        });
    });

    importBtn.addEventListener("click", () => {
        hideStatus();
        importFile.value = "";
        importFile.click();
    });

    importFile.addEventListener("change", async () => {
        const file = importFile.files[0];
        if (!file) return;

        let backup;
        try {
            backup = parseBackupFile(await file.text());
        } catch (err) {
            return showStatus(err.message, true);
        }

        await askPassword({
            title: "İçe aktar",
            text: `"${file.name}" dosyasının şifresini girin.`,
            submitLabel: "İçe aktar",
            confirm: false,
            onSubmit: async (password) => {
                const imported = await decryptBackup(backup, password); // yanlış şifrede hata fırlatır
                const { added, skipped } = await mergeAccounts(imported);
                let msg = `${added} hesap eklendi.`;
                if (skipped) msg += ` ${skipped} hesap zaten vardı, atlandı.`;
                showStatus(msg);
            },
        });
    });

    // İçe aktarılanları mevcut listeye ekler. Aynı secret zaten varsa atlar,
    // isim çakışırsa sonuna numara ekler ("Yönetim paneli 2").
    async function mergeAccounts(imported) {
        const next = [...accounts];
        let added = 0;
        let skipped = 0;

        for (const item of imported) {
            if (next.some((a) => a.secret === item.secret)) {
                skipped++;
                continue;
            }
            const taken = (name) => next.some((a) => a.label.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr"));
            let label = item.label;
            for (let n = 2; taken(label); n++) label = `${item.label} ${n}`;

            next.push({ ...item, id: crypto.randomUUID(), label });
            added++;
        }

        if (added) {
            accounts = next;
            await saveAccounts(accounts);
            render();
        }
        return { added, skipped };
    }

    function downloadFile(content, filename) {
        const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function showStatus(message, isError = false) {
        backupStatus.textContent = message;
        backupStatus.classList.toggle("is-error", isError);
        backupStatus.classList.remove("hidden");
    }

    function hideStatus() {
        backupStatus.classList.add("hidden");
    }

    // ───────────── Ana şifre ─────────────

    const lockScreen = document.getElementById("lockScreen");
    const layout = document.getElementById("layout");
    const unlockForm = document.getElementById("unlockForm");
    const unlockInput = document.getElementById("unlockInput");
    const unlockError = document.getElementById("unlockError");
    const unlockBtn = document.getElementById("unlockBtn");
    const securityDesc = document.getElementById("securityDesc");
    const securityOn = document.getElementById("securityOn");
    const securityOff = document.getElementById("securityOff");
    const securityStatus = document.getElementById("securityStatus");
    const autoLockSelect = document.getElementById("autoLock");
    let state = "none";

    // Hesaplar ya da kilit durumu değişince (popup'ta / başka sekmede de olsa) sayfayı güncelle
    const refresh = watchAccounts(async () => {
        const ctx = await vaultContext();
        state = ctx.state;
        const locked = state === "locked";
        lockScreen.classList.toggle("hidden", !locked);
        layout.classList.toggle("hidden", locked);

        if (locked) {
            accounts = [];
            if (editingId) resetForm();
            if (backupDialog.open) backupDialog.close();
            document.getElementById("passwordDialog").close();
            render();
            unlockInput.focus();
            return;
        }

        securityOn.classList.toggle("hidden", state !== "unlocked");
        securityOff.classList.toggle("hidden", state === "unlocked");
        securityDesc.textContent = state === "unlocked"
            ? "Açık. Hesaplar bu bilgisayarda şifreli saklanıyor."
            : "Kapalı. Hesaplar bu bilgisayarda şifresiz saklanıyor.";
        if (state === "unlocked") autoLockSelect.value = String(ctx.vault.autoLockMinutes ?? DEFAULT_AUTO_LOCK);

        try {
            accounts = await loadAccounts();
        } catch (err) {
            if (err instanceof VaultLockedError) return refresh();
            throw err;
        }
        render();
        await addPendingQr();
    });

    unlockForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        unlockError.classList.add("hidden");
        unlockBtn.disabled = true;
        unlockBtn.textContent = "Açılıyor…";
        try {
            await unlockVault(unlockInput.value);
            unlockForm.reset();
        } catch (err) {
            unlockError.textContent = err.message;
            unlockError.classList.remove("hidden");
            unlockInput.select();
        } finally {
            unlockBtn.disabled = false;
            unlockBtn.textContent = "Kilidi aç";
        }
    });

    document.getElementById("vaultEnable").addEventListener("click", () => {
        hideSecurityStatus();
        askPassword({
            title: "Ana şifre belirle",
            text: "Hesaplar bu şifreyle şifrelenip saklanacak; kodları görmek için kilidi açmanız gerekecek. "
                + "Şifre unutulursa hesaplar açılamaz, önce bir yedek almanız önerilir.",
            submitLabel: "Şifrele",
            confirm: true,
            minLength: MIN_MASTER_LENGTH,
            onSubmit: async (password) => {
                await enableVault(password);
                showSecurityStatus("Ana şifre belirlendi, hesaplar şifrelendi.");
            },
        });
    });

    document.getElementById("vaultLock").addEventListener("click", () => lockVault());

    document.getElementById("vaultChange").addEventListener("click", async () => {
        hideSecurityStatus();
        let current = null;
        await askPassword({
            title: "Şifreyi değiştir",
            text: "Önce mevcut ana şifrenizi girin.",
            submitLabel: "Devam",
            confirm: false,
            minLength: 1,
            onSubmit: async (password) => {
                const { [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY);
                await openVault(vault, password); // yanlışsa hata fırlatır, pencere açık kalır
                current = password;
            },
        });
        if (current === null) return;
        await askPassword({
            title: "Yeni ana şifre",
            text: "Hesaplar yeni şifreyle yeniden şifrelenecek.",
            submitLabel: "Değiştir",
            confirm: true,
            minLength: MIN_MASTER_LENGTH,
            onSubmit: async (password) => {
                await changeVaultPassword(current, password);
                showSecurityStatus("Ana şifre değiştirildi.");
            },
        });
    });

    document.getElementById("vaultDisable").addEventListener("click", () => {
        hideSecurityStatus();
        askPassword({
            title: "Ana şifreyi kaldır",
            text: "Hesaplar bu bilgisayarda yeniden şifresiz saklanacak. Onaylamak için ana şifrenizi girin.",
            submitLabel: "Kaldır",
            confirm: false,
            minLength: 1,
            onSubmit: async (password) => {
                await disableVault(password);
                showSecurityStatus("Ana şifre kaldırıldı.");
            },
        });
    });

    autoLockSelect.addEventListener("change", async () => {
        await setAutoLock(Number(autoLockSelect.value));
        showSecurityStatus("Otomatik kilit ayarı kaydedildi.");
    });

    function showSecurityStatus(message, isError = false) {
        securityStatus.textContent = message;
        securityStatus.classList.toggle("is-error", isError);
        securityStatus.classList.remove("hidden");
    }

    function hideSecurityStatus() {
        securityStatus.classList.add("hidden");
    }

    // Sayfa kullanıldıkça otomatik kilit süresi baştan başlasın (en fazla 30 sn'de bir yazar)
    let lastTouch = 0;
    const onActivity = () => {
        if (state !== "unlocked" || Date.now() - lastTouch < 30000) return;
        lastTouch = Date.now();
        touchVault();
    };
    document.addEventListener("pointerdown", onActivity);
    document.addEventListener("keydown", onActivity);

    await refresh();
    if (state === "unlocked") touchVault();

    let ticks = 0;
    setInterval(() => {
        updateCodes();
        // Otomatik kilit zamanı geldiyse kilitle (vaultState süresi geçmiş anahtarı siler)
        if (state === "unlocked" && ++ticks % 5 === 0) vaultState();
    }, 1000);
});

// Düzenleme formunda gösterilecek secret. Basamak/süre/algoritma varsayılandan farklıysa
// kaydederken kaybolmasınlar diye otpauth:// linki olarak gösterilir.
function secretForEditing(account) {
    const isDefault = (account.digits || 6) === 6 && (account.period || 30) === 30
        && (account.algorithm || "SHA1") === "SHA1";
    if (!isDefault) return makeTotp(account).toString();
    return account.secret.match(/.{1,4}/g).join(" "); // "JBSW Y3DP EHPK 3PXP"
}

// Üst banttaki Sistem / Açık / Koyu seçici. Seçim popup'ta da geçerli olur.
function setupThemePicker() {
    const picker = document.getElementById("themePicker");
    const buttons = picker.querySelectorAll("[data-theme-value]");
    const sync = () => {
        const mode = currentTheme();
        buttons.forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themeValue === mode)));
    };
    buttons.forEach((b) => b.addEventListener("click", () => saveTheme(b.dataset.themeValue)));
    document.addEventListener("themechange", sync);
    sync();
}

// Şifre penceresini açar. onSubmit hata fırlatırsa (ör. yanlış şifre) pencere açık kalır
// ve hata gösterilir; başarılı olursa veya Vazgeç'e basılırsa kapanır.
function askPassword({ title, text, submitLabel, confirm, onSubmit, minLength = MIN_PASSWORD_LENGTH }) {
    const dialog = document.getElementById("passwordDialog");
    const form = document.getElementById("passwordForm");
    const input = document.getElementById("passwordInput");
    const confirmInput = document.getElementById("passwordConfirm");
    const confirmField = document.getElementById("confirmField");
    const error = document.getElementById("dialogError");
    const submitBtn = document.getElementById("dialogSubmit");
    const cancelBtn = document.getElementById("dialogCancel");

    document.getElementById("dialogTitle").textContent = title;
    document.getElementById("dialogText").textContent = text;
    submitBtn.textContent = submitLabel;
    confirmField.classList.toggle("hidden", !confirm);
    input.autocomplete = confirm ? "new-password" : "current-password";
    form.reset();
    error.classList.add("hidden");

    const showError = (msg) => {
        error.textContent = msg;
        error.classList.remove("hidden");
    };

    return new Promise((resolve) => {
        const close = () => {
            form.removeEventListener("submit", onFormSubmit);
            cancelBtn.removeEventListener("click", close);
            dialog.removeEventListener("close", onDialogClose);
            form.reset();
            if (dialog.open) dialog.close();
            resolve();
        };

        async function onFormSubmit(e) {
            e.preventDefault();
            error.classList.add("hidden");
            const password = input.value;

            if (password.length < minLength) {
                return showError(minLength > 1 ? `Şifre en az ${minLength} karakter olmalı.` : "Şifreyi girin.");
            }
            if (confirm && password !== confirmInput.value) {
                return showError("Şifreler aynı değil.");
            }

            submitBtn.disabled = true;
            const originalLabel = submitBtn.textContent;
            submitBtn.textContent = "Lütfen bekleyin…";
            try {
                await onSubmit(password);
                close();
            } catch (err) {
                showError(err.message);
                input.select();
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = originalLabel;
            }
        }

        form.addEventListener("submit", onFormSubmit);
        cancelBtn.addEventListener("click", close);
        // Esc ile ya da sayfa kilitlenince kapanırsa da temizlensin. "close" olayı geç gelir:
        // bir önceki pencerenin kapanışı bu pencere açıkken gelirse yok sayılır.
        const onDialogClose = () => { if (!dialog.open) close(); };
        dialog.addEventListener("close", onDialogClose);
        dialog.showModal();
        input.focus();
    });
}
