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
| `GET /users`, `POST /users`, `PATCH /users/:id`, `PATCH /users/:id/password` | `owner` |

Panel tarafındaki karşılığı `panel/src/lib/permissions.ts`; iki taraf birebir eşleşir.

## Çift kayıt koruması (`Idempotency-Key`)

Kimlikli `POST/PUT/PATCH` isteklerine `Idempotency-Key: <uuid>` başlığı eklenebilir
(en fazla 100 karakter). İlk yanıt 24 saat saklanır; aynı anahtar tekrar gelirse işlem
yapılmaz, aynı durum kodu ve gövde döner. Aynı anahtar farklı gövdeyle 422; ilk istek
hâlâ işleniyorsa 409 (istemci kısa süre sonra tekrar dener). Hatalı yanıtlar saklanmaz.
Mobil uygulamanın çevrimdışı kuyruğu her işlem için bu başlığı gönderir.

## Auth

| Metot | Yol | Açıklama |
|---|---|---|
| POST | `/auth/register` | Organizasyon + sahip kullanıcı oluşturur |
| POST | `/auth/login` | `{ accessToken, user, organization }` + refresh çerezi |
| POST | `/auth/refresh` | Refresh çereziyle yeni access token; çerez yenilenir |
| POST | `/auth/logout` | Oturumu kapatır, çerezi siler |
| GET | `/auth/me` | Profil |
| GET | `/auth/sessions` | Açık oturumlar (cihazlar); `current` mevcut olanı işaretler |
| DELETE | `/auth/sessions/:id` | Kendi oturumlarından birini kapatır |
| POST | `/auth/sessions/revoke-others` | Mevcut oturum dışındakileri kapatır |
| POST | `/auth/forgot-password` | `{ email }`; her zaman 204. Kayıtlı/aktif hesaba 30 dk geçerli, tek kullanımlık bağlantı (saatte en fazla 3) |
| POST | `/auth/reset-password` | `{ token, newPassword }`; tüm oturumlar kapanır, giriş kilidi kalkar. Geçersiz/süresi dolmuş 400 |
| POST | `/auth/change-password` | `{ currentPassword, newPassword }`; diğer cihazlar kapanır. Yanlış mevcut şifre 400 |

**Oturumlar.** Her giriş `sessions` koleksiyonunda bir kayıt açar (cihaz başına).
Refresh token tarayıcıda yalnızca `httpOnly; SameSite=Strict` çerezde durur
(`imalathanem_rt`), yanıt gövdesine yazılmaz. Her yenilemede token döner;
eski token 30 saniyelik tolerans dışında tekrar gelirse oturum iptal edilir
(çalınmış token belirtisi). Access token `sid` taşır: iptal edilen oturumun
access tokenı süresini beklemeden düşer. Oturum 7 gün hareketsizlikte, en geç
30 günde kapanır. Pasife alınan üyenin tüm oturumları kapanır.

**Mobil istemci** çerez tutmaz: `X-Auth-Transport: body` başlığı gönderirse
refresh token gövdede döner; `refresh`/`logout` isteklerinde `{ refreshToken }`
gövdeden okunur.

**Giriş kilidi.** Aynı hesaba 5 ardışık hatalı şifre 15 dakika kilit (429).

## Cihaz bildirimi (`/devices`)

| Metot | Yol | Notlar |
|---|---|---|
| PUT | `/devices/push-token` | `{ token: "ExponentPushToken[...]", platform: "ios"\|"android" }`; mevcut oturuma bağlanır, aynı token başka oturumdaysa oradan kalkar |
| DELETE | `/devices/push-token` | Bu cihaza bildirim gönderimini kapatır |

Token oturuma bağlı olduğu için çıkış, oturum iptali, şifre değişikliği veya üyenin pasife
alınmasıyla birlikte o cihaza bildirim gitmesi de durur.

## Cari (`/customers`)

Tüm uçlar yalnızca `owner` ve `teklif` (bakiye içerir); silme yalnızca `owner`.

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

Fatura alanları (`taxOffice`, `district`, `email`, `paymentTermDays`) da opsiyoneldir;
`paymentTermDays` (0–365) fatura formunda vade tarihini doldurur.

Bakiye `$inc` ile atomik güncellenir. İşaret kuralı: satış faturası, ödeme, alış
iadesi ve `ters_kayit` `+`; tahsilat, alış faturası, satış iadesi ve `iptal` `−`.
Pozitif bakiye = alacak. `tone` saklanmaz, bakiyeden türetilir.

`POST /customers/:id/transactions` mobil uygulama için korunur; panel tahsilat ve
ödemeyi `/payments` ile yapar.

## Ön muhasebe

Uçların hepsi `owner` ve `teklif` rolüne açık. **Bu uçlarda tüm tutarlar kuruş
cinsinden tam sayıdır** (istek ve yanıt). Cari defteri (`ledger_entries.amount`)
TL ondalık kalır. Çok belgeli yazmalar tek MongoDB transaction'ında yapılır
(replica set gerekir).

### Faturalar (`/invoices`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/invoices` | `direction`, `status`, `customerId`, `workOrderId`, `paymentStatus` (`odenmedi\|kismi\|odendi\|gecikmis`), `from`, `to`, `search`, sayfalama |
| GET | `/invoices/:id` | |
| POST | `/invoices` | taslak oluşturur; toplamları sunucu hesaplar |
| PATCH | `/invoices/:id` | yalnız taslak |
| DELETE | `/invoices/:id` | yalnız taslak, soft delete |
| POST | `/invoices/:id/issue` | numara alır (`SERI+YIL+9 hane`), deftere yazar, cari bilgisi dondurulur |
| POST | `/invoices/:id/cancel` | ters kayıt; bağlı tahsilat varsa reddedilir |

Türler: `SATIS`, `IADE`, `TEVKIFAT`, `ISTISNA`, `OZELMATRAH`. Fatura kesmek için
firma fatura bilgileri dolu olmalı. Teklif onaylanınca iş emrine bağlı taslak
satış faturası otomatik oluşur/güncellenir (kesilmişse dokunulmaz).

### Kasa ve banka (`/cash-accounts`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/cash-accounts` | `archived=true` arşivlileri de getirir; ilk çağrıda varsayılan TRY kasa açılır |
| POST | `/cash-accounts` | `kind: kasa\|banka\|pos`, `openingBalance` |
| PATCH | `/cash-accounts/:id` | `name`, `iban` |
| POST | `/cash-accounts/:id/archive` | yalnız bakiye 0 iken |
| GET | `/cash-accounts/:id/movements` | `from`, `to`, sayfalama |
| POST | `/cash-accounts/transfers` | virman; aynı para birimi |

### Tahsilat ve ödeme (`/payments`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/payments` | `customerId`, `accountId`, `direction`, `from`, `to`, sayfalama |
| GET | `/payments/open-invoices` | `customerId`, `direction` |
| POST | `/payments` | `allocations` yoksa en eski vadeden otomatik dağıtılır; `[]` avans |
| POST | `/payments/:id/allocate` | avansı faturaya bağlar |
| POST | `/payments/:id/cancel` | defter, kasa ve fatura bağlantıları geri alınır |

## İş emirleri (`/work-orders`)

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/work-orders` | `search`, `status`, `customerId`, `sort`, `page`, `pageSize` |
| GET | `/work-orders/stats` | |
| GET | `/work-orders/:id` | |
| POST | `/work-orders` | `customerId` **veya** `customerName` zorunlu; `title` opsiyonel |
| PATCH | `/work-orders/:id` | |
| DELETE | `/work-orders/:id` | soft delete |
| POST | `/work-orders/:id/notes` | `activity`'ye `note` kaydı düşer |
| POST | `/work-orders/:id/quotes` | `lines` (ölçü satırı biçiminde, birim fiyat zorunlu) ya da kalemsiz teklifte `amount` (KDV hariç) zorunlu; `discount` (TL), `vatRate` (`0`/`1`/`10`/`20`, varsayılan `0`), `title`, `validUntil`, `note` opsiyonel |
| PATCH | `/work-orders/:id/quotes/:quoteId` | `status: beklemede \| onaylandi \| reddedildi` |
| PATCH | `/work-orders/:id/status` | yalnızca bir sonraki duruma |
| GET | `/work-orders/step-members/:key` | adım ataması için ekip listesi; rol `:key`'den türer |
| POST | `/work-orders/step-members/:key` | adım formundan ekip üyesi; rol `:key`'den türer (`imalat`/`montaj` → `usta`, `teslimat` → `sofor`) |
| PUT | `/work-orders/:id/steps/:key` | adım kaydı; gövde adım tipine göre değişir |

`title` iş emrinin kısa başlığıdır. Panel açılış formunda zorunlu tutar; **DTO'da
opsiyoneldir** — alan sonradan eklendi, başlıksız POST atan istemciler kırılmasın.
Gönderilmezse boş string saklanır. Alan öncesi açılmış kayıtlarda hiç yok; `toResponse`
`''` döndürdüğü için migration gerekmedi. `search` `code`, `title`, `customerName` ve
`productName` üzerinde çalışır. `PATCH /work-orders/:id` ile sonradan düzeltilebilir.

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

### Süreç adımları (`steps[]`)

İş emri açılırken organizasyonun o anki `processSteps` dizisi **sırasıyla** iş emrine
kopyalanır. Ayarlar’da sonradan yapılan sıralama/seçim değişikliği yalnızca yeni iş
emirlerini etkiler; devam eden işin sırası ortasından değişmez.

`steps[]` alanı sonradan eklendi: eski kayıtlarda yok ve yanıtta boş dizi döner —
bu kayıtlar `PATCH /work-orders/:id/status` akışında kalır, migration yapılmadı.

`PUT /work-orders/:id/steps/:key` gövdesi adım anahtarına göre doğrulanır
(global `ValidationPipe` yerine controller içinde `plainToInstance` + `validate`):

| Adım | Gövde |
|---|---|
| `olcu` | `lines` (ürün + ölçü; `unitPrice` opsiyonel) ya da eski kayıtlar için `dimensions` zorunlu; `measuredAt`, `notes` opsiyonel. Teklif oluşturmaz |
| `teklif` | boş — adım, `approvedQuoteId` doluysa tamamlanır. Sırası gelmişse teklif onaylanınca kendiliğinden kaydedilir |
| `imalat` | `assigneeIds` opsiyonel dizi (rolü `usta` ya da `owner`); `notes` opsiyonel. İlk ustanın adı iş emrinin üst düzey `assigneeName` alanına yazılır |
| `teslimat` | `driverId` opsiyonel (rolü `sofor` ya da `owner`); `notes` opsiyonel |
| `montaj` | `assigneeIds` opsiyonel dizi (rolü `usta` ya da `owner`); `notes` opsiyonel |

Kurallar:

- Kendinden **önceki tüm adımlar** `tamamlandi` değilse `400` döner.
- Rol `:key`’e bağlıdır (`STEP_TO_ROLES`), `owner` her adımda yetkilidir.
- Durum `updateStatus` üzerinden değil `syncStatus` semantiğiyle ilerler: asla geriye
  gitmez, `progress` monoton artar. Son adım tamamlanınca iş emri `tamamlandi`/`100`.
  Üretim ve sevkiyat modülleri durumu adımların önüne geçirebilir; monoton koruma
  bunu güvenli kılar.
- Atamada isim istemciden gelmez: `:id` doğrulanır (organizasyonda mı, `active` mi,
  rolü adıma uygun mu) ve isim `steps[].data` içine denormalize edilir.
  Üretim/montaj `assignees[]` tutar; `assigneeId`/`assigneeName` ilk atanan kişidir
  (eski kayıtlar ve liste ekranı için).
- `POST /work-orders/step-members/:key` gövdesi `name`, `email`, `phone`, `password`
  alır; rol istemciden gelmez. `olcu`/`teklif` anahtarında `400` döner.
- Adım gövdeleri `forbidNonWhitelisted` ile doğrulanır: eski alan gönderen istemci
  `400` alır. Bu yüzden api ve panel birlikte deploy edilir. Eski kayıtlardaki
  `address`, `teamName`, `customerApproved`, `deliveredAt`, `installedAt` alanları
  migrate edilmedi; yalnızca okunur (panel timeline'ı gösterir).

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

Tutar alanları: `subtotal` (kalem toplamı ya da girilen tutar) − `discount` = net;
`vatAmount` = net × `vatRate` / 100; `amount` = net + KDV. Cari ve onay `amount` ile
yürür. Alanlar sonradan eklendi: eski tekliflerde `lines: []`, `subtotal = amount`,
KDV ve iskonto `0` döner.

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
| GET | `/reports/summary` | `from`, `to` (ISO tarih); verilmezse son 12 ay. Yalnızca `owner`, `teklif` (mali veri) |
| GET | `/reports/operations` | `{ overdueWorkOrders, criticalStock, emptyStock }`; mali veri yok, tüm roller |

Döner: aylık iş emri hacmi, iş emri/üretim/sevkiyat durum dağılımları, ortalama tamamlanma
süresi (gün), geciken iş emri sayısı, kritik stok listesi, en yüksek alacaklı cariler.

Stok ve cari bakiye **anlık** durumdur; tarih aralığı bunlara uygulanmaz.

## Organizasyon & Kullanıcılar

| Metot | Yol | Roller |
|---|---|---|
| GET | `/organizations/me` | herkes |
| PATCH | `/organizations/me/process-steps` | `owner` |
| PATCH | `/organizations/me/billing` | `owner` — fatura satıcı bilgileri ve seri (3 büyük harf) |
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
| `invoices` | `{organizationId, issueDate}`, `{organizationId, customerId, status}`, `{organizationId, workOrderId}`, `{organizationId, number}` (unique, kısmi) |
| `counters` | `{organizationId, key}` (unique) |
| `cash_accounts` | `{organizationId, archivedAt}`, `{organizationId, isDefault}` (unique, kısmi) |
| `cash_movements` | `{organizationId, accountId, at}` |
| `payments` | `{organizationId, date}`, `{organizationId, customerId, date}` |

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

Depolama Cloudflare R2 üzerindedir. Tarayıcı R2'ye hiç konuşmaz: yükleme ve
indirme Nest üzerinden akar. Yanıtlarda anahtar, imzalı URL veya bucket bilgisi
yoktur.

| Metot | Yol | Notlar |
|---|---|---|
| GET | `/files/status` | `{ configured: boolean }` — panel arayüzü buna bakar |
| GET | `/files?ownerEntity=&ownerId=` | kayda bağlı dosyalar (`purpose=olcu` / `untagged` isteğe bağlı) |
| POST | `/files` | `multipart/form-data`: `file` + `ownerEntity` + `ownerId` (+ isteğe bağlı `purpose`) |
| GET | `/files/:id/content` | içerik akışı; JWT gerekir |
| DELETE | `/files/:id` | kayıt soft delete, R2 nesnesi gerçekten silinir |

**Sınırlar:** JPEG, PNG, WEBP, HEIC, PDF; en fazla 15 MB.
Tür ve boyut sunucuda doğrulanır; istemci beyanı kabul edilmez.

**Nesne anahtarı:** `{organizationId}/{ownerEntity}/{ownerId}/{uuid}-{dosya-adı}`
Ölçü adımı için dördüncü segment `olcu` olur.
Anahtar sunucuda üretilir. `{organizationId, key}` unique — aynı dosya iki kez
kaydedilemez.

### R2 kurulumu

1. Cloudflare > R2 > bucket oluştur.
2. **R2 > Manage API Tokens > Create API Token** → *Object Read & Write*.
3. `.env` içine `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
4. Bucket herkese kapalı kalsın. CORS gerekmez; tarayıcı R2'ye istek atmaz.

`R2_ENDPOINT` yalnızca yerel geliştirmede S3 uyumlu başka bir sunucuya (MinIO gibi)
yönlendirmek içindir. R2 sanal-host stilini desteklemediği için istemci daima
path-style kullanır.
