# Gizlilik Politikası — POLAT OTP Generator

_Son güncelleme: 6 Aralık 2026_

POLAT OTP Generator ("eklenti"), iki adımlı doğrulama (2FA) için zamana dayalı tek kullanımlık kodlar (TOTP) üreten bir Chrome eklentisidir. Bu politika, eklentinin hangi verileri nasıl işlediğini açıklar.

## Kısaca

- Eklenti **hiçbir veriyi toplamaz, hiçbir sunucuya göndermez**, kimseyle paylaşmaz ve satmaz.
- Tüm veriler **yalnızca sizin bilgisayarınızda**, Chrome'un eklentiye ayırdığı depoda durur.
- Eklentide reklam, analiz veya izleme aracı yoktur. Eklenti hiçbir ağ isteği yapmaz.

## İşlenen veriler

| Veri | Nerede durur | Ne için |
|---|---|---|
| Hesap adı ve secret key (gizli anahtar), kod uzunluğu, süre ve algoritma | Bu bilgisayarda, `chrome.storage.local` | Doğrulama kodlarını üretmek |
| Tema tercihi (sistem / açık / koyu) | Bu bilgisayarda, `chrome.storage.local` | Görünümü hatırlamak |
| QR taramasında okunan hesap bilgisi | Geçici olarak bellekte, `chrome.storage.session` | Hesabı ayarlar sayfasına aktarmak; eklenir eklenmez silinir, tarayıcı kapanınca da silinir |

Secret key'ler kimlik doğrulama bilgisidir. Bu bilgiler bilgisayarınızdan çıkmaz ve geliştirici dahil kimse tarafından görülemez.

## İzinler

- **`storage`:** Hesapları ve tema tercihini bilgisayarınızda saklamak için.
- **`activeTab`:** Yalnızca eklentideki "QR tara" düğmesine bastığınızda, açık sekmenin ekran görüntüsünü alıp içindeki QR kodu okumak için. Ekran görüntüsü yalnızca o anda bellekte işlenir; kaydedilmez ve hiçbir yere gönderilmez. Eklenti başka hiçbir zaman sayfalarınızı okumaz.

## Pano ve dosyalar

- Bir koda tıkladığınızda kod panonuza kopyalanır. Eklenti panonuzu okumaz. Tek istisna, ayarlar sayfasında QR resmini kendiniz yapıştırdığınız durumdur.
- Ayarlar sayfasında seçtiğiniz ya da sürüklediğiniz QR resimleri yalnızca bilgisayarınızda okunur.
- **Yedek dosyası:** "Dışa aktar" ile oluşturulan dosya bilgisayarınıza indirilir. İçeriği, belirlediğiniz şifreden türetilen anahtarla (PBKDF2-SHA256, 600.000 tur) AES-256-GCM kullanılarak şifrelenir. Şifre bilinmeden dosya açılamaz. Şifre hiçbir yerde saklanmaz; unutulursa yedek geri yüklenemez.

## Verilerinizi silme

- Ayarlar sayfasından bir hesabı sildiğinizde, o hesap bilgisayarınızdan kalıcı olarak silinir.
- Eklentiyi kaldırdığınızda Chrome eklentinin tüm verilerini siler.
- Oluşturduğunuz yedek dosyaları sizin kontrolünüzdedir; onları siz silersiniz.

## Dış bağlantılar

Eklentideki "polat.dev" bağlantısı yalnızca siz tıkladığınızda açılır. Bu site eklentinin bir parçası değildir.

## Değişiklikler

Bu politika değişirse güncel sürüm bu sayfada yayımlanır ve yukarıdaki tarih güncellenir.

## İletişim

Sorularınız için: https://github.com/polat-dev/polat-otp-generator/issues

---

# Privacy Policy — POLAT OTP Generator

_Last updated: December 6, 2026_

POLAT OTP Generator ("the extension") is a Chrome extension that generates time-based one-time passwords (TOTP) for two-factor authentication (2FA). This policy explains which data the extension handles and how.

## Summary

- The extension **does not collect any data and does not send it to any server**. It does not share or sell data.
- All data stays **only on your computer**, in the storage Chrome provides to the extension.
- The extension contains no ads, analytics or tracking. It makes no network requests.

## Data handled

| Data | Where it is stored | Purpose |
|---|---|---|
| Account name and secret key, code length, period and algorithm | On this computer, `chrome.storage.local` | To generate verification codes |
| Theme preference (system / light / dark) | On this computer, `chrome.storage.local` | To remember the appearance |
| Account data read from a scanned QR code | Temporarily in memory, `chrome.storage.session` | To pass the account to the settings page; removed as soon as it is added, and when the browser closes |

Secret keys are authentication information. They never leave your computer and cannot be seen by anyone, including the developer.

## Permissions

- **`storage`:** To store accounts and the theme preference on your computer.
- **`activeTab`:** Used only when you click "Scan QR" in the extension, to capture the visible tab and read the QR code in it. The screenshot is processed in memory at that moment; it is not saved and not sent anywhere. The extension does not read your pages at any other time.

## Clipboard and files

- When you click a code, it is copied to your clipboard. The extension does not read your clipboard, except when you paste a QR image yourself on the settings page.
- QR images you choose or drag onto the settings page are read only on your computer.
- **Backup file:** The file created with "Export" is downloaded to your computer. Its contents are encrypted with AES-256-GCM using a key derived from the password you choose (PBKDF2-SHA256, 600,000 iterations). The file cannot be opened without the password. The password is never stored; if you forget it, the backup cannot be restored.

## Deleting your data

- Deleting an account on the settings page permanently removes it from your computer.
- Uninstalling the extension makes Chrome delete all of its data.
- Backup files you create are under your control; you delete them yourself.

## External links

The "polat.dev" link in the extension opens only when you click it. That website is not part of the extension.

## Changes

If this policy changes, the current version will be published on this page and the date above will be updated.

## Contact

For questions: https://github.com/polat-dev/polat-otp-generator/issues
