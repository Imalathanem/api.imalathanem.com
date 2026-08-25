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
| `POST /work-orders/:id/quotes`, `PATCH /work-orders/:id/quotes/:quoteId` | `owner`, `teklif` |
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

Zorunlu tek alan `name` (ad soyad ya da unvan). `phone`, `city`, `address` ve
`taxNumber` boş bırakılabilir; boş string gönderilmesi alanı temizler.
`taxNumber` girilirse 10 hane (VKN) veya 11 hane (TC kimlik) olmalı — checksum
doğrulaması bilerek yapılmıyor. Bu alanlar sonradan eklendi, eski kayıtlarda
yok; yanıtta `''` olarak döner, migration gerekmedi.

Bakiye `$inc` ile atomik güncellenir. İşaret kuralı: fatura ve ödeme `+`, tahsilat `−`.
Pozitif bakiye = alacak. `tone` saklanmaz, bakiyeden türetilir.

## İş emirleri (`/work-orders`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/work-orders` | `search`, `status`, `customerId`, `sort`, `page`, `pageSize` |
| GET | `/work-orders/stats` | |
| GET | `/work-orders/:id` | |
| POST | `/work-orders` | `customerId` **veya** `customerName`, `productId` **veya** `productName` zorunlu |
| PATCH | `/work-orders/:id` | |
| DELETE | `/work-orders/:id` | soft delete |
| POST | `/work-orders/:id/notes` | `activity`'ye `note` kaydı düşer |
| POST | `/work-orders/:id/quotes` | `amount` zorunlu; `title`, `validUntil`, `note` opsiyonel |
| PATCH | `/work-orders/:id/quotes/:quoteId` | `status: beklemede \| onaylandi \| reddedildi` |
| PATCH | `/work-orders/:id/status` | yalnızca bir sonraki duruma |

`customerId` verilirse müşteri doğrulanır ve unvan cari karttan alınır; `customerName`
denormalize saklanır, böylece liste sorgusu join gerektirmez. Eski kayıtlarda `customerId`
`null`'dır — bu yüzden migration gerekmedi.

`productId` verilirse stok kartı doğrulanır, ürün adı karttan alınır ve **birim,
kartta tanımlı `units` listesinden biri olmak zorundadır** — değilse `400` geçerli
birimleri listeleyerek döner. Ürün de müşteri gibi denormalize saklanır
(`productName`); eski kayıtlarda `productId` `null`.

`quantity` ve `unit` **oluştururken opsiyoneldir**: iş emri açılırken miktar çoğu
zaman belli değildir, sonradan `PATCH /work-orders/:id` ile girilir. Verilmezlerse
kayıtta `null` dururlar ve yanıtta `null` dönerler — birim doğrulaması yalnızca bir
değer gönderildiğinde çalışır. `PATCH` içinde açıkça `null` göndermek alanı
temizler; alanı hiç göndermemek mevcut değeri korur.

Durum akışı: `bekliyor → uretimde → sevkiyatta → tamamlandi`. Atlamalı geçiş `400` döner.
`sort=durum` sıralaması sunucuda `$indexOfArray` ile yapılır, böylece sayfalama bozulmaz.

### Teklifler

Teklifler iş emri dokümanının içinde gömülü `quotes[]` dizisinde durur (`activity[]`
ile aynı desen). Bir iş emrine birden fazla teklif girilir, **aynı anda yalnızca biri
onaylı** olabilir; iş onaylanan teklifle yürür.

`approvedQuoteId` ve `approvedAmount` özet alanları `quotes[]` dizisinden türetilir.
Ekleme ve karar tek bir aggregation pipeline içinde yapılır:

- teklif numarası (`no`) `$size` ile pipeline içinde üretilir — eşzamanlı iki ekleme
  aynı numarayı almaz,
- onaylama sırasında önceki onaylı teklif **beklemeye** döner (reddedilmiş sayılmaz)
  ve özet alanlar dizinin son halinden yeniden hesaplanır — dizi ile özet alanlar
  çelişemez.

Kullanıcıdan gelen metinler pipeline içinde `$literal` ile sarılır; aksi halde `$` ile
başlayan bir metin alan yolu olarak yorumlanır.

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

Bir ürün birden fazla birimde sipariş edilebilir: `units[]` iş emrinde seçilebilecek
birimleri, `unit` ise stok takip birimini tutar (`quantity` her zaman `unit`
cinsindendir). `unit` her zaman `units` içinde olmak zorunda — güncellemede alanlardan
yalnızca biri gönderilse bile kural kayıttaki güncel diğer değerle birlikte doğrulanır.
Birimler arasında **miktar dönüşümü yapılmaz**; metre ile m² arasındaki ilişki ürüne
özgüdür ve sistem bunu bilmez. Eski kartlarda `units` yok, okunurken `[unit]` varsayılır.
`location` zorunlu değil.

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
| `audit_logs` | `{organizationId, at}`, `{organizationId, entity, entityId, at}` |
| `files` | `{organizationId, ownerEntity, ownerId, createdAt}`, `{organizationId, key}` (unique) |

Index'ler `src/database/database.service.ts` içindeki `ensureIndexes()` ile açılışta kurulur.

## Denetim kaydı (`/audit`)

| Metot | Yol | Roller |
|---|---|---|
| GET | `/audit` | `owner` |

Filtreler: `entity`, `entityId`, `action`, `actorUserId`, `from`, `to` + sayfalama.

Kayıt, `AuditInterceptor` tarafından **tek yerden** yazılır: `POST/PATCH/PUT/DELETE`
isteklerinin tamamı, controller sınıfına göre bir varlığa eşlenerek kaydedilir.
Okuma istekleri ve kimlik uçları kayda girmez. `password`, `refreshToken`,
`accessToken`, `token` alanları gövdeden temizlenir.

Kayıt yazımı başarısız olursa ana işlem bozulmaz — hata loglanır, istek devam eder.

## Dosyalar (`/files`)

Depolama Cloudflare R2 üzerindedir. Dosyalar **tarayıcıdan doğrudan** R2'ye yüklenir;
API yalnızca imzalı bağlantı üretir ve yükleme sonrası kaydı doğrular.

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/files/status` | `{ configured: boolean }` — panel arayüzü buna bakar |
| GET | `/files?ownerEntity=&ownerId=` | kayda bağlı dosyalar |
| POST | `/files/upload-url` | 1. adım: imzalı PUT bağlantısı (5 dk) |
| POST | `/files/confirm` | 2. adım: yükleme sonrası kayıt |
| GET | `/files/:id/download-url` | imzalı GET bağlantısı (15 dk) |
| DELETE | `/files/:id` | kayıt soft delete, R2 nesnesi gerçekten silinir |

**Sınırlar:** JPEG, PNG, WEBP, HEIC, PDF; en fazla 15 MB.
Boyut ve tür istemcinin beyanına göre değil, yükleme sonrası R2'deki nesneden
(`HEAD`) okunarak doğrulanır.

**Nesne anahtarı:** `{organizationId}/{ownerEntity}/{ownerId}/{uuid}-{dosya-adı}`
Anahtar sunucuda üretilir. Onay adımında sahiplik anahtarın kendisinden doğrulanır,
bu yüzden ayrıca "bekleyen yükleme" durumu tutulmaz. `{organizationId, key}` unique —
aynı dosya iki kez kaydedilemez.

### R2 kurulumu

1. Cloudflare > R2 > bucket oluştur.
2. **R2 > Manage API Tokens > Create API Token** → *Object Read & Write*.
3. `.env` içine `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
4. Bucket **CORS** ayarı (tarayıcı doğrudan PUT yaptığı için zorunlu):

```json
[
  {
    "AllowedOrigins": ["http://localhost:5173", "https://panel.imalathanem.com"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3000
  }
]
```

5. Bucket'ı herkese açık yayınlıyorsan `R2_PUBLIC_BASE_URL` ver; vermezsen indirmeler
imzalı bağlantıyla yapılır (önerilen).

`R2_ENDPOINT` yalnızca yerel geliştirmede S3 uyumlu başka bir sunucuya (MinIO gibi)
yönlendirmek içindir. R2 sanal-host stilini desteklemediği için istemci daima
path-style kullanır.
