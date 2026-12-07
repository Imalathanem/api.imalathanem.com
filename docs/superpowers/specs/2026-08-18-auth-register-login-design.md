# İmalathanem auth — kayıt ve giriş (katalog)

Tarih: 2026-08-18  
Kapsam: `api.imalathanem.com` NestJS API. Firma kaydı, sahip kullanıcı, e-posta/şifre girişi. Panel ve mobil yok.

## Amaç

Sistemin başlangıç işlemi: bir imalathane firması ve ilk sahibi katalogda oluşsun; sahip e-posta + şifre ile girsin. Atölye verisi ayrı veritabanlarında tutulacak; bu dilimde atölye DB’si açılmaz.

## Kararlar

- Kiracı modeli: kayıtta **firma (organization) + sahip (owner)**. Atölyeler sonra eklenir.
- İzolasyon (ileri): her atölye ayrı DB, adı `hane_<atolyeslug>`. Firma ve kullanıcılar ortak katalogda.
- Bu dilim: yalnızca katalog API. Panel (`app.imalathanem.com`) sonra.
- Giriş: yalnızca e-posta + şifre. E-posta sistemde tek; katalog firmayı bilir.

## Dışında kalanlar

- `imalathanem.com` (pazarlama) ve `mobile.imalathanem.com` değişikliği
- Panel UI, React Query, Zod form
- E-posta doğrulama, şifre sıfırlama, davet, `member` oluşturma
- Atölye CRUD ve `hane_<slug>` DB provisioning
- Ödeme, plan seçimi
- Çok cihazlı refresh listesi (bu dilimde tek oturum)
- Cookie oturumu

## Mimari

Tek `MongoClient`. Varsayılan DB: `hane_katalog`. Atölye DB’leri bu dilimde açılmaz; aynı client sonra `db("hane_" + slug)` ile kullanılır.

Modüller:

| Modül | Sorumluluk |
|---|---|
| `database` | Tek MongoClient, katalog DB. Atölye `db("hane_" + slug)` çağrısı bu dilimde yazılmaz. |
| `organizations` | Firma schema / document / types |
| `users` | Kullanıcı schema, DTO, documents, types, service |
| `auth` | register, login, refresh, logout, me; JWT; guard |

`users` yapısı referans: `schema`, `dto`, `documents`, `types`. `any` yok.

Kayıt telafisi (standalone Mongo’da transaction şart değil): organization insert → user insert; user fail olursa organization silinir.

## Veri modeli (`hane_katalog`)

### `organizations`

```
{
  _id: ObjectId,
  name: string,
  slug: string,          // unique; girişte kullanılmaz
  status: "active" | "disabled",
  createdAt: Date,
  updatedAt: Date
}
```

Slug: firma adından. Küçük harf, ASCII, Türkçe karakterler sadeleşir (`ş`→`s`, `ı`→`i`, `ğ`→`g`, `ü`→`u`, `ö`→`o`, `ç`→`c`). Boşluk/ayraç `-`. Çakışırsa `acme`, `acme-2`, `acme-3`.

### `users`

```
{
  _id: ObjectId,
  organizationId: ObjectId,
  email: string,         // lowercase, global unique
  passwordHash: string,  // Argon2id
  name: string,
  role: "owner" | "member",
  status: "active" | "disabled",
  refreshTokenHash: string | null,
  refreshTokenExpiresAt: Date | null,
  createdAt: Date,
  updatedAt: Date
}
```

Şifre belgede tutulmaz. Kayıtta `role: "owner"`. Index: `users.email` unique, `users.organizationId`, `organizations.slug` unique.

## HTTP API

Base: mevcut Nest port (`PORT` veya 3000). JSON. Hata gövdesi Nest exception filter çıktısı; mesajlar Türkçe.

### `POST /auth/register` → 201

Gövde:

```
{
  organizationName: string,
  name: string,
  email: string,
  password: string
}
```

Yanıt (şifre yok):

```
{
  user: { id, name, email, role, organizationId },
  organization: { id, name, slug },
  accessToken: string,
  refreshToken: string
}
```

### `POST /auth/login` → 200

Gövde: `{ email, password }`. Yanıt register ile aynı şekil. Yeni refresh hash kullanıcıya yazılır; önceki oturum düşer.

### `POST /auth/refresh` → 200

Gövde: `{ refreshToken }`. Yeni `accessToken` + `refreshToken`; eski refresh geçersiz (rotation).

### `POST /auth/logout` → 204

Gövde: `{ refreshToken }`. Hash silinir (`null`). Token yok/uyuşmazsa yine 204 (idempotent).

### `GET /auth/me` → 200

Header: `Authorization: Bearer <accessToken>`. Yanıt: `{ user, organization }` (token’lar yok).

## Token

- Access: ~15 dakika. Payload: `sub` (userId), `organizationId`, `role`.
- Refresh: ~7 gün. Kullanıcı belgesinde hash’lenmiş saklanır (düz token yazılmaz).
- Korumalı rota: `Authorization: Bearer <accessToken>`.

## Hata ve güvenlik

| Durum | Kod | Not |
|---|---|---|
| Eksik/geçersiz alan, zayıf şifre | 400 | Şifre: min 8, en az bir harf ve bir rakam |
| E-posta kayıtlı | 409 | |
| Slug türetilemez / aşırı çakışma | 409 | |
| Yanlış e-posta veya şifre | 401 | Aynı mesaj: `Geçersiz e-posta veya şifre` |
| `disabled` kullanıcı veya firma | 403 | |
| Geçersiz/süresi dolmuş refresh | 401 | |
| Access yok/bozuk | 401 | |
| Token geçerli, kullanıcı yok | 401 | |
| Token geçerli, kullanıcı veya firma `disabled` | 403 | |

- Rate limit: `POST /auth/register` ve `POST /auth/login` IP başına.
- Şifre ve hash loglanmaz; yanıtta hash yok.
- CORS origin’leri env (`CORS_ORIGINS`); varsayılan localhost.
- Global `ValidationPipe`: `whitelist`, `forbidNonWhitelisted`, `transform`.

## Ortam

```
MONGODB_URI
MONGODB_CATALOG_DB=hane_katalog
JWT_ACCESS_SECRET
JWT_REFRESH_SECRET
JWT_ACCESS_EXPIRES=15m
JWT_REFRESH_EXPIRES=7d
CORS_ORIGINS=http://localhost:3000,http://localhost:4321
PORT=3000
```

Bağlantı: tek client, uygulama ömrü boyunca reuse. Pool değerleri varsayılan sürücü ayarı (uzun ömürlü Nest process); özel `maxPoolSize` bu dilimde yok.

## Test

- Unit: slug, Argon2 doğrulama, JWT payload, servis kuralları (çakışan e-posta, disabled hesap).
- e2e: register 201; aynı e-posta 409; login doğru/yanlış; refresh; logout sonrası refresh 401; `GET /auth/me` token ile 200, tokesiz 401.
- Test DB: `hane_katalog_test`. Üretim verisine dokunulmaz.
- Lint temiz.

## Başarı ölçütü

Kayıt bir firma + sahip üretir. Aynı e-posta ikinci kez kayıt olamaz. Login access+refresh döner. `GET /auth/me` firmayı ve kullanıcıyı token’dan çözer. Atölye DB’si oluşmaz.
