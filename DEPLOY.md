# Yayına alma

Üç parça, üç Docker imajı:

| Parça | Klasör | İmaj | Dış dünyaya açık mı |
|---|---|---|---|
| Tanıtım sitesi | `imalathanem.com` | nginx, statik | Evet — `imalathanem.com` |
| Panel | `panel.imalathanem.com` | nginx, statik + `/api` vekili | Evet — `panel.imalathanem.com` |
| API | `api.imalathanem.com` | Node | **Hayır** — yalnızca panel konteyneri erişir |

Panel, `/api/*` isteklerini iç ağdaki API'ye iletir. Böylece tarayıcı yalnızca
tek bir adresle konuşur (CORS yok, çerez aynı sitede) ve API internete açılmaz.

```
tarayıcı ──HTTPS──► [TLS: Cloudflare / Caddy] ──► panel (nginx :80) ──/api──► api (:3000) ──► MongoDB
                                               └─► site  (nginx :80)                      └─► R2
```

## 1. Yayından önce (bir kez)

- [ ] **MongoDB Atlas şifresini değiştir.** Eski bağlantı adresi bir oturum kaydına düştü.
      Atlas → Database Access → kullanıcı → Edit Password. Yeni adresi yalnızca sunucu ortamına yaz.
- [ ] Atlas → Network Access: yalnızca sunucunun IP'si. `0.0.0.0/0` olmasın.
- [ ] Atlas → Backup: sürekli yedek (Continuous Backup) açık; bir kez geri yükleme dene.
- [ ] Güçlü JWT sırrı üret (her ortam için ayrı):
      `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
- [ ] Cloudflare R2: bucket **public değil**; API token yalnızca o bucket'a Object Read & Write.
- [ ] Hukuki metinlerdeki `[köşeli parantez]` alanlarını doldur (`imalathanem.com/src/pages/*.md`) ve hukukçuya okut.
- [ ] Alan adları: `imalathanem.com` → site, `panel.imalathanem.com` → panel. HTTPS zorunlu.

## 2. Ortam değişkenleri (API)

| Değişken | Örnek | Not |
|---|---|---|
| `NODE_ENV` | `production` | Swagger kapanır, CSP ve güvenli çerez açılır |
| `MONGODB_URI` | `mongodb+srv://...` | Zorunlu |
| `MONGODB_CATALOG_DB` | `hane_katalog` | |
| `JWT_ACCESS_SECRET` | 64 karakter rastgele | Zayıfsa API **açılmaz** |
| `JWT_ACCESS_EXPIRES` | `15m` | |
| `JWT_REFRESH_EXPIRES` | `7d` | Hareketsiz oturum ömrü; en fazla 30 gün |
| `CORS_ORIGINS` | `https://panel.imalathanem.com` | localhost içerirse API açılmaz |
| `TRUST_PROXY` | `1` | nginx arkasında gerçek IP için (Cloudflare da varsa `2`) |
| `PANEL_URL` | `https://panel.imalathanem.com` | Şifre sıfırlama bağlantısı; https değilse API açılmaz |
| `RESEND_API_KEY` | Doğrulanmış alan adına kısıtlı gönderim anahtarı | Boşsa e-posta gitmez (hata loglanır) |
| `MAIL_FROM` | `İmalathanem <no-reply@imalathanem.com>` | Resend’de doğrulanan alana ait bir adres olmalı |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | | Boşsa dosya uçları 503 döner |

Panel imajı: `API_UPSTREAM` (varsayılan `http://api:3000`), derlemede `VITE_SITE_URL`.

## 3. Örnek `docker-compose.yml`

Üç klasörün yanına (üst dizine) koyun:

```yaml
services:
  api:
    build: ./api.imalathanem.com
    env_file: ./api.production.env   # git'e girmez
    restart: unless-stopped
    # ports yok: API yalnızca iç ağda

  panel:
    build:
      context: ./panel.imalathanem.com
      args:
        VITE_SITE_URL: https://imalathanem.com
    environment:
      API_UPSTREAM: http://api:3000
    depends_on: [api]
    restart: unless-stopped
    ports: ["127.0.0.1:8080:80"]    # önünde TLS sonlandırıcı

  site:
    build: ./imalathanem.com
    restart: unless-stopped
    ports: ["127.0.0.1:8081:80"]
```

TLS için en kolay yol Cloudflare (Full strict) ya da sunucuda Caddy:

```
panel.imalathanem.com {
  reverse_proxy 127.0.0.1:8080
}
imalathanem.com {
  reverse_proxy 127.0.0.1:8081
}
```

## 4. Yayından sonra

- [ ] `https://panel.imalathanem.com/api/health` → `{"status":"ok","db":"up"}`
- [ ] Bu adrese dakikalık uptime izleme kur (UptimeRobot, Better Stack vb.).
- [ ] Kayıt ol → giriş → sayfayı yenile (oturum kalmalı) → çıkış → Güvenlik sayfasında cihazlar.
- [ ] Dosya yükle (fotoğraf + PDF), aç, sil.

## Bilinmesi gerekenler

- **Eski oturumlar:** Bu sürümle oturum sistemi değişti. Mevcut kullanıcılar bir kez yeniden giriş yapar.
  `users` koleksiyonundaki eski `refreshTokenHash`/`refreshTokenExpiresAt` alanları artık kullanılmaz;
  zararsızdır, istenirse silinebilir:
  `db.users.updateMany({}, { $unset: { refreshTokenHash: "", refreshTokenExpiresAt: "" } })`
- **Oturumlar** `sessions` koleksiyonundadır; süresi dolanlar TTL index ile kendiliğinden silinir.
- **Şifresini unutan:** giriş ekranındaki "Şifremi unuttum" ile e-postaya bağlantı gider (Resend gerekir).
  Sahip, ekip üyesine Ekip sayfasından "Şifre ver" ile de yeni şifre verebilir.
- **E-posta teslim edilebilirliği:** gönderen alan adı için Resend alan adı doğrulamasını ve gönderim DNS kayıtlarını [kök README’deki Resend adımlarına](../README.md#resend-ile-e-posta-gönderimi) göre tamamlayın.
