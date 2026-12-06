// QR kod okuma yardımcıları (vendor/jsQR.js kütüphanesini kullanır).

// Bir resimdeki (Blob, File veya data URL) QR kodu okur ve içindeki metni döndürür.
// QR bulunamazsa null döner.
async function readQrText(source) {
    const blob = typeof source === "string" ? await (await fetch(source)).blob() : source;
    const bitmap = await createImageBitmap(blob);

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = jsQR(data, width, height, { inversionAttempts: "attemptBoth" });
    return result ? result.data : null;
}

// QR metnini hesap bilgisine çevirir: { label, secret, digits, period, algorithm }
function parseOtpQr(text) {
    if (!text) throw new Error("Resimde QR kod bulunamadı.");
    const lower = text.trim().toLowerCase();
    if (lower.startsWith("otpauth-migration://")) {
        throw new Error("Bu, Google Authenticator'ın dışa aktarma QR'ı. Lütfen sitenin kendi kurulum QR kodunu kullanın.");
    }
    if (!lower.startsWith("otpauth://")) {
        throw new Error("Bu QR kod bir doğrulama (2FA) kurulum kodu değil.");
    }
    return parseSecretInput(text);
}
