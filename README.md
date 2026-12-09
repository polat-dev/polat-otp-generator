# POLAT OTP Generator

İki adımlı doğrulama (2FA) için TOTP kodları üreten bir Chrome eklentisi. Google Authenticator gibi uygulamaların ürettiği 6 haneli kodları tarayıcıda, telefona uzanmadan almanızı sağlar.

## Özellikler

- **Tek tıkla kod:** Eklenti simgesine tıklayın, karta tıklayınca kod panoya kopyalanır.
- **QR koddan hesap ekleme:** Açık sayfadaki QR kodu ekrandan tarayın ya da QR resmini seçin, sürükleyin veya yapıştırın.
- **Elle ekleme:** Hesap adı ve secret key ile. Boşluk ve tireler otomatik temizlenir.
- **Ana şifre (isteğe bağlı):** Hesaplar bilgisayarda şifreli saklanır; kodları görmek için kilidi açarsınız. Belirlediğiniz süre kullanılmayınca ve tarayıcı kapanınca kendiliğinden kilitlenir.
- **Şifreli yedek:** Hesapları şifreyle korunan bir dosyaya aktarın, başka bir bilgisayarda geri yükleyin.
- **Açık / koyu tema.**

## Gizlilik ve güvenlik

- Hesaplar yalnızca bu bilgisayarda, Chrome'un eklenti deposunda (`chrome.storage.local`) saklanır. Hiçbir sunucuya gönderilmez; eklentide ağ isteği yoktur. Ana şifre belirlenmezse bu depoda şifresiz durur; bilgisayara erişimi olan biri ya da bir zararlı yazılım okuyabilir.
- Ana şifre belirlendiyse hesap listesi, ana şifreden PBKDF2-SHA256 (600.000 tur) ile türetilen anahtarla AES-256-GCM kullanılarak şifrelenmiş olarak saklanır. Ana şifre saklanmaz; kilit açıkken türetilen anahtar yalnızca bellekte (`chrome.storage.session`) tutulur ve kilitlenince ya da tarayıcı kapanınca silinir. Ana şifre unutulursa hesaplar açılamaz.
- Yedek dosyası, belirlediğiniz şifreden PBKDF2-SHA256 (600.000 tur) ile türetilen anahtarla AES-256-GCM kullanılarak şifrelenir. Şifre olmadan açılamaz.
- İzinler:
  - `storage`: hesapları, tema ve otomatik kilit ayarını cihazda saklamak; kilit açıkken anahtarı bellekte tutmak için.
  - `activeTab`: yalnızca "QR tara"ya bastığınızda açık sekmenin ekran görüntüsünü alıp QR kodu okumak için.

Ayrıntılar: [Gizlilik Politikası](PRIVACY.md)

## Kurulum

**Chrome Web Mağazası:** _(yayınlanınca bağlantı eklenecek)_

**Kaynaktan:**

1. Depoyu indirin.
2. Chrome'da `chrome://extensions` sayfasını açın, sağ üstten **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle** ile bu klasörü seçin.

## Mağaza paketi

```sh
./build.sh
```

`manifest.json`'daki sürümle `dist/polat-otp-<sürüm>.zip` üretir. Her yüklemede `version` artırılmalı.

## Lisans

[MIT](LICENSE). Kullanılan üçüncü taraf kütüphaneler ve lisansları: [vendor/README.md](vendor/README.md).
