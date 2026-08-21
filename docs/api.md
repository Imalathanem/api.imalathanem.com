# İmalathanem API

NestJS + MongoDB. Tüm uçlar `Authorization: Bearer <accessToken>` ister (auth uçları hariç).
Her sorgu, token'daki `organizationId` ile sınırlıdır — bir organizasyon başkasının verisini göremez.

Swagger: `GET /docs`

## Ortak davranışlar

**Liste zarfı.** Bütün liste uçları aynı şekli döner:

```json
{ "items": [...], "total": 42, "page": 1, "pageSize": 25 }
```

`page` (varsayılan 1) ve `pageSize` (varsayılan 25, üst sınır 100) sorgu parametreleridir.

**Soft delete.** `DELETE` kayıtları silmez, `deletedAt` yazar. Listeler ve detay uçları
silinmiş kayıtları döndürmez; bağlı kayıtların referansı kopmaz.

**Kod üretimi.** `code` alanları organizasyon başına artar (`CR-0001`, `SK-0001`,
`İE-2026-0001`, `ÜR-2026-0001`, `SV-2026-0001`). `{organizationId, code}` unique index
vardır; eşzamanlı yazmada çakışan istek yeniden dener.

**Hız sınırı.** IP başına 60 saniyede 100 istek; aşımda `429`.

## Roller

`owner` · `olcu` · `teklif` · `usta` · `sofor`

| Uç | Roller |
|---|---|
| Okuma uçları (`GET`) | oturum açmış herkes |
| `POST/PATCH /customers`, `POST /customers/:id/transactions` | `owner`, `teklif` |
| `POST/PATCH /work-orders` | `owner`, `teklif` |
| `PATCH /work-orders/:id/status` | `owner`, `usta`, `sofor` |
| `POST /work-orders/:id/notes` | oturum açmış herkes |
| `POST/PATCH /stock`, `POST /stock/:id/movements` | `owner`, `usta` |
| `POST/PATCH /production`, `PATCH /production/:id/status` | `owner`, `usta` |
| `POST/PATCH /shipping`, `PATCH /shipping/:id/status` | `owner`, `sofor` |
| Tüm `DELETE` uçları | `owner` |
| `GET /users`, `POST /users`, `PATCH /users/:id` | `owner` |

Panel tarafındaki karşılığı `panel/src/lib/permissions.ts`; iki taraf birebir eşleşir.

## Auth

| Metot | Yol | Açıklama |
|---|---|---|
| POST | `/auth/register` | Organizasyon + sahip kullanıcı oluşturur |
| POST | `/auth/login` | `{ accessToken, refreshToken, ... }` |
| POST | `/auth/refresh` | Refresh token ile yeni oturum |
| POST | `/auth/logout` | Refresh token'ı geçersiz kılar |

## Cari (`/customers`)

Müşteri ve tedarikçi aynı koleksiyonda; `type: 'musteri' | 'tedarikci'`.
**İş emri ve sevkiyat yalnızca `musteri` tipindeki cariye bağlanabilir.**

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/customers` | `search`, `type`, `tone`, `sort`, `page`, `pageSize` |
| GET | `/customers/stats` | `{ total, receivable, payable }` |
| GET | `/customers/:id` | |
| POST | `/customers` | |
| PATCH | `/customers/:id` | |
| DELETE | `/customers/:id` | soft delete |
| POST | `/customers/:id/transactions` | `type: tahsilat\|odeme\|fatura` |

Bakiye `$inc` ile atomik güncellenir. İşaret kuralı: fatura ve ödeme `+`, tahsilat `−`.
Pozitif bakiye = alacak. `tone` saklanmaz, bakiyeden türetilir.

## İş emirleri (`/work-orders`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/work-orders` | `search`, `status`, `customerId`, `sort`, `page`, `pageSize` |
| GET | `/work-orders/stats` | |
| GET | `/work-orders/:id` | |
| POST | `/work-orders` | `customerId` **veya** `customerName` zorunlu |
| PATCH | `/work-orders/:id` | |
| DELETE | `/work-orders/:id` | soft delete |
| POST | `/work-orders/:id/notes` | `activity`'ye `note` kaydı düşer |
| PATCH | `/work-orders/:id/status` | yalnızca bir sonraki duruma |

`customerId` verilirse müşteri doğrulanır ve unvan cari karttan alınır; `customerName`
denormalize saklanır, böylece liste sorgusu join gerektirmez. Eski kayıtlarda `customerId`
`null`'dır — bu yüzden migration gerekmedi.

Durum akışı: `bekliyor → uretimde → sevkiyatta → tamamlandi`. Atlamalı geçiş `400` döner.
`sort=durum` sıralaması sunucuda `$indexOfArray` ile yapılır, böylece sayfalama bozulmaz.

## Stok (`/stock`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/stock` | `search`, `tone`, `sort`, `page`, `pageSize` |
| GET | `/stock/stats` | |
| GET | `/stock/:id` | |
| POST | `/stock` | `sku` organizasyon içinde benzersiz; çakışma `409` |
| PATCH | `/stock/:id` | miktar burada değişmez |
| DELETE | `/stock/:id` | soft delete |
| POST | `/stock/:id/movements` | `type: giris \| cikis` |

Miktar yalnızca hareket kaydıyla değişir. Çıkışta yeterlilik kontrolü
`findOneAndUpdate` filtresinin içindedir (`quantity: { $gte: n }`), oku-sonra-yaz değil —
eşzamanlı çıkışlar stoğu negatife düşüremez. Yetersizse `400`.

## Üretim (`/production`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/production` | `search`, `status`, `workOrderId`, `sort`, `page`, `pageSize` |
| GET | `/production/stats` | |
| GET | `/production/:id` | |
| POST | `/production` | `workOrderId` opsiyonel |
| PATCH | `/production/:id` | |
| DELETE | `/production/:id` | soft delete |
| PATCH | `/production/:id/status` | |

Durum akışı: `kuyrukta → uretimde → kalite → tamamlandi`.
Bağlı iş emri varsa: üretim `uretimde` olunca iş emri `uretimde`, `tamamlandi` olunca
iş emri `sevkiyatta` durumuna taşınır. Senkron **ileri yönlüdür** — iş emri zaten daha
ileri bir durumdaysa dokunulmaz.

## Sevkiyat (`/shipping`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/shipping` | `search`, `status`, `customerId`, `workOrderId`, `sort`, `page`, `pageSize` |
| GET | `/shipping/stats` | |
| GET | `/shipping/drivers` | Şoför seçimi için ekip listesi (`owner`, `sofor`) |
| GET | `/shipping/:id` | |
| POST | `/shipping` | `customerId` **veya** `customerName` zorunlu |
| PATCH | `/shipping/:id` | |
| DELETE | `/shipping/:id` | soft delete |
| PATCH | `/shipping/:id/status` | |

Durum akışı: `hazirlaniyor → yolda → teslim`. `teslim` olunca bağlı iş emri `tamamlandi`
durumuna taşınır. Plaka büyük harfe normalize edilir. `driverUserId` aynı organizasyonda
doğrulanır; ad denormalize saklanır.

`GET /shipping/drivers` şoför rolüne de açıktır — `GET /users` yalnızca `owner`'a açık
olduğu için şoför kendi ekibinden atama yapabilsin diye bu uç ayrı durur.

## Rapor (`/reports`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/reports/summary` | `from`, `to` (ISO tarih); verilmezse son 12 ay |

Döner: aylık iş emri hacmi, iş emri/üretim/sevkiyat durum dağılımları, ortalama tamamlanma
süresi (gün), geciken iş emri sayısı, kritik stok listesi, en yüksek alacaklı cariler.

Stok ve cari bakiye **anlık** durumdur; tarih aralığı bunlara uygulanmaz.

## Organizasyon & Kullanıcılar

| Metot | Yol | Roller |
|---|---|---|
| GET | `/organizations/me` | herkes |
| PATCH | `/organizations/me/process-steps` | `owner` |
| GET/POST | `/users` | `owner` |
| PATCH | `/users/:id` | `owner` |

## Koleksiyonlar ve index'ler

| Koleksiyon | Index |
|---|---|
| `users` | `email` (unique), `organizationId` |
| `organizations` | `slug` (unique) |
| `customers` | `{organizationId, updatedAt}`, `{organizationId, code}` (unique) |
| `stock_items` | `{organizationId, updatedAt}`, `{organizationId, code}` (unique), `{organizationId, sku}` (unique) |
| `work_orders` | `{organizationId, createdAt}`, `{organizationId, code}` (unique), `{organizationId, customerId}` |
| `production_jobs` | `{organizationId, createdAt}`, `{organizationId, code}` (unique), `{organizationId, workOrderId}` |
| `shipments` | `{organizationId, createdAt}`, `{organizationId, code}` (unique), `{organizationId, customerId}`, `{organizationId, workOrderId}` |

Index'ler `src/database/database.service.ts` içindeki `ensureIndexes()` ile açılışta kurulur.
