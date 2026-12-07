# Ön Muhasebe: Fatura, Tahsilat, Kasa/Banka ve e-Fatura

Tarih: 2026-10-01
Kapsam: `api.imalathanem.com` + `panel.imalathanem.com` (mobil karşılığı "Yönetim" parçasında ele alınır, bu spec'in dışında)

## Amaç

Küçük atölyelerin büyük muhasebe programlarına ihtiyaç duymadan satış/alış faturası kesmesi, e-Fatura/e-Arşiv göndermesi, tahsilat ve ödemeyi kasa/banka hesaplarıyla takip etmesi. Ürün ilkesi değişmez: **herkesin anlayabileceği sadelik**. Gelişmiş vergi seçenekleri vardır ama gerekmeyen kullanıcı onları hiç görmez.

## Parçalar

Ön muhasebe birden çok bağımsız alt projeye bölündü. Bu spec yalnızca ilk sürümü (1A + 1B) tanımlar.

| Parça | İçerik | Durum |
|---|---|---|
| **1A** | Fatura (iç kayıt), kasa/banka hesapları, tahsilat/ödeme, iş emri bağlantısı | Bu spec |
| **1B** | e-Fatura/e-Arşiv gönderimi (Nilvera), gelen fatura kutusu | Bu spec |
| 2 | Çek/senet portföyü | Sonra |
| 3 | Gider kaydı (cari dışı: kira, elektrik, maaş) | Sonra |
| 4 | Raporlar: alacak yaşlandırma, cari ekstre PDF + WhatsApp paylaşım, gelir-gider, KDV özeti | Sonra |

1A, 1B olmadan çalışır (faturalar "iç kayıt" olarak kesilir). 1B, 1A'nın fatura modelinin üstüne kurulur. Her biri ayrı uygulama planı alır.

## Kararlar

- **e-Fatura ilk sürümde var.** GİB'e doğrudan değil, özel entegratör üzerinden gidilir.
- **Atölye kendi entegratör hesabını bağlar.** İmalathanem bayi değildir; atölye entegratör portalında ürettiği API anahtarını panele girer. Şifre saklanmaz.
- **İlk entegratör Nilvera** (açık REST API, Bearer API anahtarı, test ortamı). Entegratör `EInvoiceProvider` arayüzünün arkasındadır; ikincisi ilk müşteri talebine göre eklenir.
- **Gelen e-Faturalar otomatik çekilir**, "onay bekliyor" kutusuna düşer, kullanıcı tek tıkla alış faturası olarak işler.
- **Vergi kapsamı tam:** kalem bazında KDV (%0/1/10/20), satır ve genel iskonto, KDV tevkifatı, KDV istisna kodları, özel matrah.
- **Tahsilat kasa/banka/POS hesaplarına girer.** Çek/senet parça 2.
- **Çok belgeli yazmalar MongoDB transaction'ı ile yapılır** (Atlas destekler). Kodda bugün transaction yok; test altyapısına replica set'li `startTestMongoReplSet` eklenir.
- **Cari bakiye kaynağı değişmez:** `ledger_entries` tek doğru kaynak olarak kalır. Faturalar ve ödemeler kaynak belgedir; deftere hareket üretirler. Çift taraflı muhasebe (hesap planı/yevmiye) **yapılmaz**.
- **Para kuruş cinsinden tam sayı tutulur** (yeni koleksiyonlarda). Mevcut defterle sınırda `kurus / 100` dönüşümü yapılır.
- **Teklif onayı artık deftere fatura yazmaz;** taslak fatura oluşturur. Bakiye fatura kesilince değişir. Geçmiş `quote_approval` kayıtlarına dokunulmaz.
- **Yetki:** owner ve teklif rolü yönetir; usta/şoför muhasebe ekranlarını görmez (mevcut `canViewReports` / `canManageAccounts` kuralıyla aynı).

## 1A — Fatura, kasa/banka, tahsilat

### Organizasyon fatura bilgileri

`OrganizationDocument` bugün yalnızca ad/slug taşıyor. Faturanın satıcı bloğu için eklenir (hepsi ayarlardan düzenlenir, ilk fatura kesilirken zorunlu alanlar eksikse form ayarlara yönlendirir):

```ts
billing: {
  legalName: string;        // Unvan
  taxNumber: string;        // VKN (10) veya TCKN (11)
  taxOffice: string;        // Vergi dairesi
  address: string;
  district: string;
  city: string;
  phone: string;
  email: string;
  iban: string | null;      // Fatura altına yazılır
  invoiceSeries: string;    // İç kayıt seri öneki, varsayılan 'IMA'
} | null
```

### Cari kart eklemeleri

`CustomerDocument`'e eklenir: `taxOffice: string`, `district: string`, `email: string`, `paymentTermDays: number | null` (varsayılan vade; fatura formunda vade tarihini önceden doldurur). Eski kayıtlarda yok; okurken boş string / null.

### `invoices`

```ts
interface InvoiceDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  direction: 'satis' | 'alis';
  /** UBL InvoiceTypeCode karşılığı */
  type: 'SATIS' | 'IADE' | 'TEVKIFAT' | 'ISTISNA' | 'OZELMATRAH';
  /** iç kayıt = entegratöre gitmez */
  documentKind: 'ic' | 'efatura' | 'earsiv';
  status: 'taslak' | 'kesildi' | 'gonderiliyor' | 'gonderildi'
        | 'kabul' | 'red' | 'hata' | 'iptal';
  /** Kesilene kadar null. İç kayıtta IMA2026000000001; e-belgede GİB numarası. */
  number: string | null;
  /** ETTN; e-belge için ilk gönderim denemesinde bir kez üretilir. */
  uuid: string | null;
  customerId: ObjectId;
  /** Kesildiği andaki cari bilgisi; cari sonradan değişse de fatura değişmez. */
  party: { name; taxNumber; taxOffice; address; district; city; email };
  issueDate: Date;
  dueDate: Date | null;
  currency: Currency;
  /** TRY dışı faturada zorunlu; 1 birim = exchangeRate TRY. */
  exchangeRate: number | null;
  lines: InvoiceLine[];
  /** Genel iskonto, kuruş. Kalem toplamına oransal dağıtılır. */
  discountTotal: number;
  totals: InvoiceTotals;          // sunucu hesaplar, istemciye güvenilmez
  workOrderId: ObjectId | null;
  /** İade faturasında iade edilen fatura */
  refInvoiceId: ObjectId | null;
  note: string | null;
  provider: ProviderState | null; // 1B
  ledgerEntryId: string | null;   // kesilince yazılan defter hareketi
  createdBy: string;
  deletedAt: Date | null;         // yalnız taslak silinebilir
  createdAt: Date;
  updatedAt: Date;
}

interface InvoiceLine {
  id: string;
  productId: ObjectId | null;     // stok kartı, isteğe bağlı
  description: string;
  quantity: number;               // ondalık olabilir (3 hane)
  unit: 'C62' | 'KGM' | 'MTR' | 'MTK' | 'SET' | 'HUR' | 'DAY';  // UBL birim kodu
  unitPrice: number;              // kuruş
  discountRate: number;           // %, 0-100
  vatRate: 0 | 1 | 10 | 20;
  vatExemptionCode: string | null;   // KDV %0 iken zorunlu (GİB istisna listesi)
  withholdingCode: string | null;    // tevkifat kodu (örn. 601…627)
  withholdingRate: number | null;    // 2/10 … 10/10, pay olarak 2..10
  specialBase: number | null;        // OZELMATRAH: kuruş
  specialBaseCode: string | null;    // OZELMATRAH: GİB özel matrah kodu
}

interface InvoiceTotals {
  lineExtension: number;   // iskonto öncesi
  discount: number;        // satır + genel
  taxBase: number;         // matrah
  vatByRate: { rate: number; base: number; vat: number }[];
  vat: number;
  withholding: number;     // tevkif edilen KDV
  payable: number;         // ödenecek = matrah + KDV - tevkifat
}
```

Hesap kuralları (`invoice-math.ts`, saf fonksiyon, ayrı test edilir):

- Satır tutarı = `round(quantity × unitPrice)`; satır iskontosu = `round(satır × discountRate / 100)`.
- Genel iskonto, satırların iskonto sonrası tutarına oranla dağıtılır; artan kuruş son satıra yazılır (toplam her zaman tam tutar).
- KDV satır bazında hesaplanır ve yuvarlanır, sonra orana göre toplanır.
- Tevkifat = `round(satır KDV × withholdingRate / 10)`.
- Tür kuralları: `TEVKIFAT` türünde en az bir satırda tevkifat kodu zorunlu; `ISTISNA` türünde %0 KDV'li satırlarda istisna kodu zorunlu; `IADE` türünde `refInvoiceId` zorunlu. `OZELMATRAH` türünde satıra ek `specialBase` (kuruş) ve özel matrah kodu girilir; KDV bu matrahtan hesaplanır.
- Tevkifat ve istisna kod listeleri `src/common/invoice/gib-codes.ts` içinde sabit tablo olarak tutulur (kod, açıklama, varsayılan oran).

Numaralama: `counters` koleksiyonunda `{ organizationId, key: 'IMA-2026' }` üzerinde `findOneAndUpdate($inc)` ile atomik sıra. Biçim `SERI + YIL + 9 hane` (GİB 16 karakter biçimiyle aynı). e-belgelerde numarayı entegratör verir.

Durum akışı (1A):

- `taslak` → düzenlenebilir, silinebilir, deftere etkisi yok.
- **Kes** (`POST /invoices/:id/issue`) → `kesildi`. Numara alınır, `party` dondurulur, deftere hareket yazılır:
  - satış → `fatura` (+, mevcut tip)
  - alış → yeni tip `alis_faturasi` (−)
  - satış iadesi → yeni tip `iade_satis` (−); alış iadesi → yeni tip `iade_alis` (+)
  - `source: 'invoice'`, yeni alan `invoiceId`.
- Kesilmiş fatura düzenlenemez. **İptal** → `iptal`, defter hareketi mevcut ters kayıt mekanizmasıyla (`reversesEntryId`) ters çevrilir. Faturaya bağlı tahsilat varsa önce tahsilat bağlantısı kaldırılmalı (hata mesajı bunu söyler).
- Döviz faturada defter tutarı faturanın para biriminde yazılır; cari para birimiyle farklıysa kesme reddedilir ("Bu cari X ile çalışıyor"). Kur yalnızca belge üstünde bilgi amaçlıdır.

Ödeme durumu saklanmaz; ödeme dağıtımlarından türetilir: `odenmedi | kismi | odendi`, `paidAmount`, `remaining`. Vade geçmiş ve kalan > 0 ise "gecikmiş".

### `cash_accounts` ve `cash_movements`

```ts
interface CashAccountDocument {
  _id; organizationId;
  kind: 'kasa' | 'banka' | 'pos';
  name: string;                 // "Merkez kasa", "Ziraat TL"
  currency: Currency;
  iban: string | null;
  /** cash_movements toplamının önbelleği; hareketle aynı işlemde $inc */
  balance: number;              // kuruş
  archivedAt: Date | null;      // silinmez, arşivlenir
  createdAt; updatedAt;
}

interface CashMovementDocument {
  _id; organizationId; accountId: ObjectId;
  at: Date;
  type: 'acilis' | 'tahsilat' | 'odeme' | 'virman_giris' | 'virman_cikis' | 'duzeltme';
  amount: number;               // kuruş, işaretli (+ giriş, − çıkış)
  paymentId: ObjectId | null;
  transferId: string | null;    // virmanın iki ayağını bağlar
  note: string | null;
  status: 'posted' | 'reversed';
  reversesMovementId: ObjectId | null;
  actorName: string;
  createdAt: Date;
}
```

- Organizasyon ilk kurulumda "Kasa" adlı TRY kasa hesabı otomatik açılır; kullanıcı hiç hesap tanımlamadan tahsilat alabilir.
- Virman: iki hareket tek MongoDB transaction'ında yazılır. Farklı para birimli hesaplar arası virman ilk sürümde yok.
- Hareket silinmez; düzeltme ters hareketle yapılır (defterle aynı ilke).

### `payments`

```ts
interface PaymentDocument {
  _id; organizationId;
  direction: 'tahsilat' | 'odeme';
  customerId: ObjectId;
  accountId: ObjectId;          // kasa/banka/pos
  method: 'nakit' | 'havale' | 'kart' | 'diger';
  amount: number;               // kuruş
  currency: Currency;           // hesap ve cari para birimiyle aynı olmalı
  date: Date;
  allocations: { invoiceId: ObjectId; amount: number }[];
  note: string | null;
  status: 'posted' | 'reversed';
  ledgerEntryId: string;
  cashMovementId: ObjectId;
  actorName: string;
  createdAt: Date;
}
```

- Tek transaction'da: ödeme belgesi + defter hareketi (`tahsilat` − / `odeme` +) + kasa hareketi + hesap bakiyesi `$inc`.
- **Dağıtım:** kullanıcı fatura seçmezse açık faturalar vade (yoksa tarih) sırasına göre en eskiden kapatılır. Faturalara dağıtılamayan artan tutar "avans" olarak cari bakiyede kalır; sonradan kesilen faturaya kullanıcı isterse eşleştirir (`POST /payments/:id/allocate`).
- Dağıtım toplamı ödeme tutarını, fatura başına dağıtım faturanın kalanını aşamaz.
- **İptal:** defter + kasa hareketi ters kaydedilir, dağıtımlar boşalır, `status: 'reversed'`.
- Mevcut "hareket ekle" (`POST /customers/:id/transactions`) diyaloğu `tahsilat/odeme` için bu akışa yönlendirilir; `fatura` tipindeki elle hareket girişi kaldırılır (artık fatura belgesiyle girilir). Eski kayıtlar ekstrede görünmeye devam eder.

### İş emri bağlantısı

- Teklif onaylanınca `syncQuoteFatura` deftere yazmak yerine iş emrine bağlı **taslak satış faturası** oluşturur/günceller (teklif kalemleri faturaya kalem olarak, teklifin `vatRate` oranıyla aktarılır; teklif iskontosu genel iskonto olur. Kalemsiz eski teklifte tek kalem: teklif başlığı, matrah `subtotal − discount`; `vatRate` 0 ise %20 varsayılır — kullanıcı keserken düzeltir. Not 2026-10-01: teklifler artık `lines`, `subtotal`, `discount`, `vatRate`, `vatAmount` taşır ve `amount` KDV dahildir). Onay geri alınırsa taslak silinir; fatura kesilmişse dokunulmaz ve iş emri ekranında uyarı görünür.
- İş emri muhasebe panelinde: bağlı faturalar, ödeme durumu, "Faturayı kes" ve "Tahsilat al" düğmeleri.

### API uçları (1A)

```
GET    /invoices?direction&status&customerId&paymentStatus&from&to&page
GET    /invoices/:id
POST   /invoices                      taslak oluştur
PATCH  /invoices/:id                  yalnız taslak
DELETE /invoices/:id                  yalnız taslak (soft)
POST   /invoices/:id/issue            kes
POST   /invoices/:id/cancel
GET    /invoices/:id/print            HTML önizleme (iç kayıt için yazdırılabilir)

GET    /cash-accounts
POST   /cash-accounts
PATCH  /cash-accounts/:id
POST   /cash-accounts/:id/archive
GET    /cash-accounts/:id/movements?from&to&page
POST   /cash-accounts/transfers       virman

GET    /payments?customerId&accountId&from&to&page
POST   /payments
POST   /payments/:id/allocate
POST   /payments/:id/cancel

GET    /customers/:id/open-invoices    tahsilat diyaloğu için
```

Hepsi `@Roles('owner', 'teklif')`. Yazan uçlar mevcut `idempotency` modülünü kullanır (çift tıklamada çift tahsilat olmaz). Her yazma işlemi `audit` modülüne kaydedilir.

## 1B — e-Fatura / e-Arşiv

### Bağlantı ayarı

```ts
// organizations.einvoice
{
  provider: 'nilvera';
  environment: 'test' | 'canli';
  apiKeyEncrypted: string;      // AES-256-GCM, anahtar EINVOICE_ENCRYPTION_KEY env
  apiKeyLast4: string;          // ekranda "••••1234"
  senderAlias: string | null;   // e-Fatura gönderici etiketi (GB)
  eArchiveSeries: string | null;
  eInvoiceSeries: string | null;
  connectedAt: Date;
  lastCheckOk: boolean;
}
```

- Ayarlar > e-Fatura: anahtarı yapıştır → sunucu entegratöre test çağrısı yapar → başarılıysa kaydedilir, firmanın e-Fatura mükellefiyeti ve etiketleri çekilir. Anahtar API yanıtlarında asla dönmez.
- `EINVOICE_ENCRYPTION_KEY` yoksa uygulama 1B uçlarını kapalı başlatır (1A etkilenmez).

### `EInvoiceProvider` arayüzü

```ts
interface EInvoiceProvider {
  verifyCredentials(): Promise<CompanyInfo>;
  lookupTaxpayer(taxNumber: string): Promise<{ isEInvoiceUser: boolean; aliases: string[] }>;
  sendInvoice(invoice: InvoiceDocument, org: OrgBilling): Promise<{ number: string; status: ProviderStatus }>;
  getStatus(kind: 'efatura' | 'earsiv', uuid: string): Promise<ProviderStatus>;
  getPdf(kind, uuid): Promise<Buffer>;
  cancelEArchive(uuid: string): Promise<void>;
  listIncoming(since: Date): Promise<IncomingInvoiceSummary[]>;
  getIncoming(uuid: string): Promise<IncomingInvoiceDetail>;
  respondIncoming(uuid: string, answer: 'kabul' | 'red', reason?: string): Promise<void>;
}
```

- `NilveraProvider` ilk uygulama: org başına API anahtarıyla oluşturulur (`ProviderFactory.forOrganization(orgId)`).
- `FakeProvider` testlerde ve `EINVOICE_PROVIDER=fake` ile yerel geliştirmede kullanılır.
- Entegratörün kendi fatura modeli (JSON) kullanılır; UBL XML'i biz üretmeyiz. Eşleme (`nilvera.mapper.ts`) tek yerde ve fixture testli.

### Gönderim akışı

1. Kullanıcı "Kes"e basar. Org'da e-Fatura bağlıysa `documentKind` belirlenir: alıcı VKN'si `lookupTaxpayer` ile sorgulanır → mükellefse `efatura` (alıcı etiketi ilk etiket; birden fazlaysa kullanıcıya seçtirilir), değilse `earsiv`. Sonuç 24 saat önbelleğe alınır.
2. Fatura `gonderiliyor` olur, `uuid` üretilir (yalnız ilk denemede), deftere hareket **bu anda** yazılır (fatura ticari olarak kesilmiştir).
3. `sendInvoice` çağrılır. Başarılıysa GİB numarası `number`'a yazılır → `gonderildi`. Hata → `hata` + `provider.lastError` (entegratör mesajı Türkçe gösterilir) + "Tekrar dene"; tekrar aynı `uuid` ile gider, entegratör tekrar kaydı reddeder (çift fatura oluşmaz).
4. Zamanlanmış iş (`@nestjs/schedule`, 10 dk) `gonderildi` durumundaki e-Faturaların yanıtını sorgular → `kabul` / `red`. `red` olursa defter hareketi otomatik ters çevrilir ve kullanıcıya bildirim düşer.
5. İptal: e-Arşivde `cancelEArchive` + ters kayıt. e-Fatura GİB kuralı gereği sistemden iptal edilemez; ekran "İade faturası kes" yönlendirmesi gösterir.

PDF: e-belgelerde `GET /invoices/:id/pdf` entegratörden çeker (önbelleğe alınmaz, her istekte taze).

### Gelen fatura kutusu

```ts
interface IncomingInvoiceDocument {
  _id; organizationId;
  uuid: string;                 // tekil index (organizationId, uuid)
  number: string;
  issueDate: Date;
  supplier: { name; taxNumber };
  currency: Currency;
  payable: number;              // kuruş
  profile: 'TEMELFATURA' | 'TICARIFATURA';
  responseDeadline: Date | null; // ticari fatura: 8 gün
  status: 'bekliyor' | 'islendi' | 'yoksayildi';
  matchedCustomerId: ObjectId | null;
  invoiceId: ObjectId | null;   // işlenince oluşan alış faturası
  fetchedAt: Date;
}
```

- Zamanlanmış iş (30 dk) her bağlı org için `listIncoming(son çekim)` çağırır; yenileri ekler.
- VKN ile tedarikçi cari eşleşir; yoksa "Yeni tedarikçi olarak aç" önerilir (ad, VKN, adres entegratör detayından dolu gelir).
- **İşle:** detay çekilir, kalemleriyle `alis` faturası oluşturulup doğrudan `kesildi` yapılır (defter `alis_faturasi`). Kalemler stok kartıyla eşleştirilmez (ilk sürümde; stok girişi ayrı iş).
- Ticari faturada **Kabul / Red** düğmeleri, son tarih geri sayımıyla.
- Zamanlanmış işler çoklu sunucuda çift çalışmasın diye `job_locks` koleksiyonunda TTL'li kilit alır.

### API uçları (1B)

```
GET    /einvoice/settings
PUT    /einvoice/settings              anahtar bağla/değiştir (test çağrısıyla)
DELETE /einvoice/settings
GET    /einvoice/taxpayer/:taxNumber   form için ön bilgi
GET    /invoices/:id/pdf
POST   /invoices/:id/retry
GET    /incoming-invoices?status&page
POST   /incoming-invoices/:id/process  { customerId? | createCustomer: true }
POST   /incoming-invoices/:id/ignore
POST   /incoming-invoices/:id/respond  { answer, reason? }
POST   /incoming-invoices/sync         elle yenile
```

Ayar uçları yalnız `owner`.

## Panel

- Menüde **Cari → Muhasebe**. Sayfa sekmeleri: **Cariler · Faturalar · Tahsilat/Ödeme · Kasa & Banka · Gelen kutusu** (gelen kutusu yalnız e-Fatura bağlıysa; bekleyen sayısı rozetle).
- **Fatura formu** (tek sayfa, `/muhasebe/faturalar/yeni`):
  - Üstte cari seçici (vergi bilgisi eksikse satır içinde tamamlatır), tarih, vade (cari varsayılan vadesinden dolar).
  - Kalem tablosu: açıklama (stok kartından seçilebilir), miktar, birim, birim fiyat, KDV oranı (varsayılan %20). Satır iskontosu ve tevkifat/istisna kolonları **"Gelişmiş" anahtarıyla** açılır; kapalıyken görünmez.
  - Fatura türü seçimi de Gelişmiş'te; varsayılan `SATIS`. Tevkifat kodu girilince tür otomatik `TEVKIFAT` olur.
  - Altta canlı toplam: matrah, KDV oran kırılımı, tevkifat, ödenecek. Hesap istemcide önizleme için aynı `invoice-math` mantığıyla yapılır; kesin değer sunucudan.
  - Düğmeler: "Taslak kaydet", "Kes" (e-Fatura bağlıysa "Kes ve gönder"; e-Fatura mı e-Arşiv mi olacağı düğme altında küçük yazıyla görünür).
- **Fatura listesi:** durum ve ödeme durumu çipleri, vadesi geçenler kırmızı, filtreler tek satırda.
- **Fatura detayı:** belge önizleme, durum zaman çizelgesi, bağlı tahsilatlar, "Tahsilat al", PDF, iptal/iade.
- **Tahsilat diyaloğu:** tutar, hesap (varsayılan son kullanılan), yöntem, tarih; altında açık faturalar otomatik dağıtılmış olarak listelenir, kullanıcı değiştirebilir.
- **Kasa & Banka:** hesap kartları (bakiye), hesap ekstresi, virman.
- **Cari detayı:** mevcut ekstreye ek "Açık faturalar" bölümü ve "Tahsilat al / Ödeme yap".
- **Ayarlar:** "Fatura bilgileri" ve "e-Fatura bağlantısı" bölümleri.
- **Dashboard:** "Vadesi geçen alacak" kutusu (mali rol).

## Hata durumları

- Eksik firma fatura bilgisi → kesme reddedilir, mesaj ayarlara bağlantı verir.
- Eksik cari vergi bilgisi (e-belgede VKN/TCKN zorunlu; e-Arşivde bireysel alıcı için TCKN yoksa `11111111111`) → form satır içinde tamamlatır.
- Entegratör erişilemez → fatura `hata`, defter hareketi durur (fatura ticari olarak kesildi); kullanıcı tekrar dener. 24 saatten uzun `hata`da kalan faturalar dashboard'da uyarı olarak görünür.
- API anahtarı geçersizleşir → `lastCheckOk: false`, ayarlar ve fatura formunda uyarı; iç kayıt kesmek her zaman mümkündür.
- Para birimi uyuşmazlığı (cari/hesap/fatura) → işlem reddedilir, açık mesaj.

## Test

- `invoice-math` için kapsamlı birim testleri: yuvarlama, genel iskonto dağıtımı, çok oranlı KDV, tevkifat, istisna, özel matrah, iade.
- Servis testleri mevcut `startTestMongo` altyapısıyla: kesme → defter, iptal → ters kayıt, tahsilat dağıtımı (FIFO, kısmi, avans), virman transaction'ı, bakiye tutarlılığı (`cash_accounts.balance` = hareket toplamı).
- 1B: `FakeProvider` ile gönderim/hata/tekrar/red akışları; `NilveraProvider` eşlemesi kayıtlı JSON fixture'larla; zamanlanmış işlerin kilidi.
- Panel: fatura formu toplamları, Gelişmiş anahtarı, tahsilat dağıtım diyaloğu.
- Uçtan uca Nilvera test ortamında elle doğrulama listesi plan sonunda.

## Kapsam dışı (bu sürüm)

Çek/senet, gider, KDV/gelir-gider raporları, ekstre PDF, e-İrsaliye, e-SMM, farklı para birimli virman, gelen fatura kalemlerinin stoğa işlenmesi, mobil ekranlar, ikinci entegratör.
