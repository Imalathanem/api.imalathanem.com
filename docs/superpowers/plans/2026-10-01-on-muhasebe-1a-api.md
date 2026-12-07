# Ön Muhasebe 1A (API) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `api.imalathanem.com`'a fatura (iç kayıt), kasa/banka hesapları ve faturaya bağlanan tahsilat/ödeme eklemek; teklif onayını deftere yazmak yerine taslak faturaya çevirmek.

**Architecture:** Fatura, ödeme ve kasa hareketi yeni koleksiyonlarda kaynak belgedir; cari bakiyeyi yine `LedgerService.post` yazar. Çok belgeli yazmalar `DatabaseService.withTransaction` ile tek MongoDB transaction'ında yapılır. Hesaplama saf fonksiyon (`invoice-math.ts`) olarak ayrı test edilir.

**Tech Stack:** NestJS 11, MongoDB Node driver (Mongoose yok), class-validator, Jest + mongodb-memory-server.

**Spec:** `docs/superpowers/specs/2026-10-01-on-muhasebe-design.md` (1A bölümü). 1B (e-Fatura) ayrı plandır; panel ayrı plandır (`panel.imalathanem.com/docs/superpowers/plans/2026-10-01-on-muhasebe-1a-panel.md`).

## Global Constraints

- Kod stili: tek tırnak + noktalı virgül (API); yorumlar Türkçe ASCII (ç/ş yerine c/s) — mevcut dosyalarla aynı. Kullanıcıya dönen hata mesajları Türkçe karakterli.
- **Yeni uçlarda tüm tutarlar kuruş cinsinden tam sayıdır** (istek ve yanıt). Defter (`ledger_entries.amount`) eskisi gibi TL ondalık kalır; sınırda `kurus / 100`.
- Her sorgu `organizationId` ile sınırlıdır. Silme: fatura taslağı soft delete (`deletedAt`); kesilmiş belge, ödeme ve kasa hareketi silinmez, ters kayıtla düzeltilir.
- Yeni muhasebe uçları `@Roles('owner', 'teklif')`; firma fatura bilgisi güncelleme yalnız owner (`OwnerGuard`).
- Idempotency ve denetim global interceptor'dür; yeni controller'lar yalnızca `CONTROLLER_ENTITY` haritasına eklenir (Task 10).
- Hiçbir task `src/ledger/ledger.service.spec.ts`, `src/common/work-order/olcu-line.utils.spec.ts`, `src/work-orders/dto/create-step-member.dto.ts` dosyalarındaki commitlenmemiş kullanıcı değişikliklerini commit'e katmaz: her commit'te dosyalar tek tek `git add` edilir.
- Testler: `npx jest <yol>`; tümü: `npx jest`. Lint: `npx eslint --fix <yollar>`. Tip: `npx tsc --noEmit -p tsconfig.json`.

## Spec'ten bilinçli sapmalar (plan kararları)

1. **`invoices.paidAmount` önbelleği saklanır** (spec "saklanmaz, türetilir" diyor). Ödeme ile aynı transaction'da `$inc` edilir; liste sorgusunda toplama gerekmez. `paymentStatus` yine yanıt anında türetilir.
2. **Yazdırma API'de değil panelde:** `GET /invoices/:id/print` yapılmaz; panel fatura JSON'undan yazdırılabilir sayfa üretir.
3. **Açık faturalar ucu** `GET /payments/open-invoices?customerId&direction` (spec: `/customers/:id/open-invoices`) — modül döngüsünü önler.
4. **`POST /customers/:id/transactions` API'de değişmez.** Mobil uygulama bu ucu kullanıyor; panel artık tahsilat/ödeme için `/payments` kullanır, elle "fatura" seçeneğini panelden kaldırır.
5. **Varsayılan kasa** kayıt anında değil, `GET /cash-accounts` ilk çağrısında (`ensureDefault`) açılır — auth modülüne bağımlılık eklenmez.
6. **Ters kayıt tipi:** mevcut `iptal` hep `−`. Eksi hareketleri (alış faturası, satış iadesi, tahsilat) tersine çevirmek için `+` yönlü yeni tip `ters_kayit` eklenir (etiket "İptal").

## Dosya haritası

```
src/database/database.service.ts                 withTransaction + yeni indexler
src/test-utils/global-setup.ts|global-teardown.ts|test-mongo.ts   replica set
src/test-utils/fake-database.ts                  (yeni) testler icin DatabaseService
src/common/customer/customer.constants.ts        yeni hareket tipleri
src/common/ledger/ledger.constants.ts            yeni kaynaklar
src/ledger/types/ledger.types.ts, ledger.service.ts   session, invoiceId/paymentId, reverse()
src/common/invoice/invoice.constants.ts          (yeni) tur/durum/birim sabitleri
src/common/invoice/gib-codes.ts                  (yeni) tevkifat/istisna/ozel matrah kodlari
src/common/invoice/invoice-math.ts (+ .spec.ts)  (yeni) saf hesap
src/organizations/...                            billing alani + PATCH me/billing
src/customers/...                                taxOffice/district/email/paymentTermDays
src/invoices/                                    (yeni modul) taslak, kes, iptal, teklif taslagi
src/cash-accounts/                               (yeni modul) hesap, hareket, virman
src/payments/                                    (yeni modul) tahsilat/odeme, dagitim, iptal
src/work-orders/work-orders.service.ts + module  teklif onayi -> taslak fatura
src/audit/...                                    yeni varliklar
src/app.module.ts                                yeni moduller
```

---

### Task 1: Transaction altyapısı ve defter genişletmesi

**Files:**
- Modify: `src/test-utils/global-setup.ts`, `src/test-utils/global-teardown.ts`, `src/test-utils/test-mongo.ts`
- Create: `src/test-utils/fake-database.ts`
- Modify: `src/database/database.service.ts`
- Modify: `src/common/customer/customer.constants.ts`, `src/common/ledger/ledger.constants.ts`
- Modify: `src/ledger/types/ledger.types.ts`, `src/ledger/ledger.service.ts`
- Test: `src/ledger/ledger.session.spec.ts` (yeni dosya — mevcut `ledger.service.spec.ts`'e dokunma)

**Interfaces:**
- Produces:
  - `DatabaseService.withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T>`
  - `fakeDatabase(client: MongoClient, db: Db): DatabaseService`
  - `TransactionType` yeni üyeler: `'alis_faturasi' | 'iade_satis' | 'iade_alis' | 'ters_kayit'`
  - `LedgerSource` yeni üyeler: `'invoice' | 'invoice_reversal' | 'payment' | 'payment_reversal'`
  - `PostLedgerEntryInput` yeni alanlar: `invoiceId?: ObjectId | null; paymentId?: ObjectId | null; session?: ClientSession`
  - `LedgerService.reverse(input: ReverseLedgerEntryInput): Promise<LedgerEntryDocument>`
  - `reverseTypeFor(type: TransactionType): 'iptal' | 'ters_kayit'`

- [ ] **Step 1: Test altyapısını replica set'e çevir**

`src/test-utils/global-setup.ts`:

```ts
import { MongoMemoryReplSet } from 'mongodb-memory-server';

/** Muhasebe yazmalari transaction kullanir; transaction replica set ister. */
export default async function globalSetup(): Promise<void> {
  const server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  (globalThis as { __TEST_MONGO__?: MongoMemoryReplSet }).__TEST_MONGO__ =
    server;
  process.env.TEST_MONGO_URI = server.getUri();
}
```

`src/test-utils/global-teardown.ts`:

```ts
import { MongoMemoryReplSet } from 'mongodb-memory-server';

export default async function globalTeardown(): Promise<void> {
  await (
    globalThis as { __TEST_MONGO__?: MongoMemoryReplSet }
  ).__TEST_MONGO__?.stop();
}
```

`src/test-utils/test-mongo.ts` içinde `MongoMemoryServer` importunu `MongoMemoryReplSet` yap, fallback satırını değiştir:

```ts
  return MongoMemoryReplSet.create({ replSet: { count: 1 } });
```

- [ ] **Step 2: `fakeDatabase` yardımcı dosyası**

`src/test-utils/fake-database.ts`:

```ts
import { ClientSession, Db, MongoClient } from 'mongodb';
import { DatabaseService } from '../database/database.service';

/**
 * Servis testleri DatabaseService'i elle kurar. withTransaction gercek
 * oturumla calisir ki transaction davranisi (geri alma) test edilebilsin.
 */
export function fakeDatabase(client: MongoClient, db: Db): DatabaseService {
  return {
    getCatalogDb: () => db,
    withTransaction: async <T>(
      fn: (session: ClientSession) => Promise<T>,
    ): Promise<T> => {
      const session = client.startSession();
      try {
        let result!: T;
        await session.withTransaction(async () => {
          result = await fn(session);
        });
        return result;
      } finally {
        await session.endSession();
      }
    },
  } as unknown as DatabaseService;
}
```

- [ ] **Step 3: `DatabaseService.withTransaction`**

`src/database/database.service.ts` importuna `ClientSession` ekle; `getCatalogDb()` altına:

```ts
  /**
   * Birden cok koleksiyona yazan muhasebe islemleri icin. Hata firlarsa
   * transaction geri alinir; withTransaction gecici hatalarda yeniden dener,
   * bu yuzden fn yan etkisiz (yalniz DB yazan) olmali.
   */
  async withTransaction<T>(
    fn: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const session = this.client.startSession();
    try {
      let result!: T;
      await session.withTransaction(async () => {
        result = await fn(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }
```

- [ ] **Step 4: Yeni hareket tipleri ve kaynaklar**

`src/common/customer/customer.constants.ts` — `TRANSACTION_TYPES` ve ilgili yerleri değiştir:

```ts
/** Ledger'daki tüm hareket tipleri (iptal dahil). */
export const TRANSACTION_TYPES = [
  ...MANUAL_TRANSACTION_TYPES,
  'iptal',
  'alis_faturasi',
  'iade_satis',
  'iade_alis',
  'ters_kayit',
] as const;
```

```ts
export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  tahsilat: 'Tahsilat',
  odeme: 'Ödeme',
  fatura: 'Fatura',
  iptal: 'İptal',
  alis_faturasi: 'Alış faturası',
  iade_satis: 'Satış iadesi',
  iade_alis: 'Alış iadesi',
  ters_kayit: 'İptal',
};

/** Bakiyeyi azaltan (−) tipler. Pozitif bakiye = alacak. */
const DECREASING_TYPES: readonly TransactionType[] = [
  'tahsilat',
  'iptal',
  'alis_faturasi',
  'iade_satis',
];

/** Pozitif bakiye = alacak. fatura/odeme/iade_alis/ters_kayit +, digerleri −. */
export function applyTransactionDelta(
  balance: number,
  type: TransactionType,
  amount: number,
): number {
  return DECREASING_TYPES.includes(type) ? balance - amount : balance + amount;
}

/** Bir hareketi geri alan tip: + hareketi iptal (−), − hareketi ters_kayit (+). */
export function reverseTypeFor(type: TransactionType): 'iptal' | 'ters_kayit' {
  return DECREASING_TYPES.includes(type) ? 'ters_kayit' : 'iptal';
}
```

`src/common/ledger/ledger.constants.ts`:

```ts
export const LEDGER_SOURCES = [
  'manual',
  'quote_approval',
  'quote_reversal',
  'invoice',
  'invoice_reversal',
  'payment',
  'payment_reversal',
] as const;
```

- [ ] **Step 5: Ledger tipleri**

`src/ledger/types/ledger.types.ts`: `import { ClientSession, ObjectId } from 'mongodb';` yap. `LedgerEntryDocument`'e `reversesEntryId` altına:

```ts
  /** Eski kayitlarda yok. */
  invoiceId?: ObjectId | null;
  paymentId?: ObjectId | null;
```

`LedgerEntryResponse`'a `invoiceId: string | null; paymentId: string | null;` ekle. `PostLedgerEntryInput`'a:

```ts
  invoiceId?: ObjectId | null;
  paymentId?: ObjectId | null;
  /** Verilirse yazmalar bu transaction icinde yapilir. */
  session?: ClientSession;
```

Dosya sonuna:

```ts
export interface ReverseLedgerEntryInput {
  organizationId: ObjectId;
  entryId: string;
  actorName: string;
  source: LedgerSource;
  message: string;
  session?: ClientSession;
}
```

- [ ] **Step 6: Failing test yaz**

`src/ledger/ledger.session.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { LEDGER_ENTRIES_COLLECTION } from './documents/ledger-entry.document';
import { LedgerService } from './ledger.service';

describe('LedgerService transaction ve ters kayit', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: LedgerService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    service = new LedgerService(fakeDatabase(client, db));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(LEDGER_ENTRIES_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Tedarikci',
      type: 'tedarikci',
      balance: 0,
      currency: 'TRY',
      deletedAt: null,
    });
  });

  const balance = async () =>
    (await db.collection(CUSTOMERS_COLLECTION).findOne({ _id: customerId }))
      ?.balance as number;

  it('alis faturasi bakiyeyi azaltir, ters kaydi geri getirir', async () => {
    const entry = await service.post({
      organizationId,
      customerId,
      type: 'alis_faturasi',
      amount: 150,
      actorName: 'Test',
      source: 'invoice',
      invoiceId: new ObjectId(),
    });
    expect(await balance()).toBe(-150);

    const reversal = await service.reverse({
      organizationId,
      entryId: entry.id,
      actorName: 'Test',
      source: 'invoice_reversal',
      message: 'İptal',
    });

    expect(reversal.type).toBe('ters_kayit');
    expect(reversal.reversesEntryId).toBe(entry.id);
    expect(await balance()).toBe(0);
    const original = await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .findOne({ id: entry.id });
    expect(original?.status).toBe('reversed');
  });

  it('transaction icinde hata olursa hareket ve bakiye geri alinir', async () => {
    const database = fakeDatabase(client, db);

    await expect(
      database.withTransaction(async (session) => {
        await service.post({
          organizationId,
          customerId,
          type: 'fatura',
          amount: 100,
          actorName: 'Test',
          source: 'invoice',
          session,
        });
        throw new Error('sonraki adim patladi');
      }),
    ).rejects.toThrow('sonraki adim patladi');

    expect(await balance()).toBe(0);
    expect(
      await db.collection(LEDGER_ENTRIES_COLLECTION).countDocuments({}),
    ).toBe(0);
  });

  it('ters kaydi iki kez yapmaz', async () => {
    const entry = await service.post({
      organizationId,
      customerId,
      type: 'fatura',
      amount: 50,
      actorName: 'Test',
      source: 'invoice',
    });
    const input = {
      organizationId,
      entryId: entry.id,
      actorName: 'Test',
      source: 'invoice_reversal' as const,
      message: 'İptal',
    };
    await service.reverse(input);

    await expect(service.reverse(input)).rejects.toThrow(
      'Hareket zaten iptal edilmiş',
    );
  });
});
```

- [ ] **Step 7: Testi çalıştır, kırmızıyı gör**

Run: `npx jest src/ledger/ledger.session.spec.ts`
Expected: FAIL — `service.reverse is not a function` / tip hatası.

- [ ] **Step 8: `LedgerService` değişiklikleri**

`src/ledger/ledger.service.ts`:
- Importlara `ConflictException` (`@nestjs/common`), `reverseTypeFor` (`customer.constants`), `ReverseLedgerEntryInput` ekle.
- `post()` içinde `entry` nesnesine `invoiceId: input.invoiceId ?? null, paymentId: input.paymentId ?? null,` ekle.
- `post()` yazmalarını oturumla yap:

```ts
    const session = input.session;

    try {
      await this.collection().insertOne(entry, { session });
    } catch (error) {
      // ...mevcut duplicate blogu aynen kalir; findOne cagrisina { session } ekle
    }

    if (!input.skipBalance) {
      const delta = applyTransactionDelta(0, input.type, amount);
      const updated = await this.customers().findOneAndUpdate(
        {
          _id: input.customerId,
          organizationId: input.organizationId,
          deletedAt: null,
        },
        { $inc: { balance: delta }, $set: { updatedAt: now } },
        { returnDocument: 'after', session },
      );

      if (!updated) {
        // Transaction icindeyse geri alma transaction'in isi.
        if (!session) {
          await this.collection().deleteOne({ _id: entry._id });
        }
        throw new NotFoundException('Cari hesap bulunamadı');
      }
    }
```

- `post()` başındaki `customers().findOne(...)` çağrısına `{ session: input.session }` ekle.
- Yeni metot (`syncQuoteFatura` üstüne):

```ts
  /**
   * Bir hareketi ters kayitla geri alir. Ters kayit ayni tutarda, ters
   * yonde yeni bir harekettir; orijinal silinmez, 'reversed' isaretlenir.
   */
  async reverse(input: ReverseLedgerEntryInput): Promise<LedgerEntryDocument> {
    const original = await this.collection().findOne(
      { organizationId: input.organizationId, id: input.entryId },
      { session: input.session },
    );

    if (!original) {
      throw new NotFoundException('Cari hareketi bulunamadı');
    }
    if (original.status !== 'posted') {
      throw new ConflictException('Hareket zaten iptal edilmiş');
    }

    const marked = await this.collection().updateOne(
      { _id: original._id, status: 'posted' },
      { $set: { status: 'reversed' } },
      { session: input.session },
    );
    if (marked.modifiedCount === 0) {
      throw new ConflictException('Hareket zaten iptal edilmiş');
    }

    return this.post({
      organizationId: original.organizationId,
      customerId: original.customerId,
      type: reverseTypeFor(original.type),
      amount: original.amount,
      currency: resolveCurrency(original.currency),
      actorName: input.actorName,
      source: input.source,
      message: input.message,
      invoiceId: original.invoiceId ?? null,
      paymentId: original.paymentId ?? null,
      workOrderId: original.workOrderId,
      reversesEntryId: original.id,
      session: input.session,
    });
  }
```

- `toResponse()`'a `invoiceId: doc.invoiceId?.toHexString() ?? null, paymentId: doc.paymentId?.toHexString() ?? null,` ekle.
- `syncQuoteFatura` üstüne `/** @deprecated Teklif onayi artik InvoicesService.syncQuoteDraft ile taslak fatura uretir. */` yorumu ekle (Task 9 çağrıyı kaldırır).

- [ ] **Step 9: Testler yeşil + tüm suite**

Run: `npx jest src/ledger src/customers src/work-orders src/reports`
Expected: PASS (replica set ile mevcut testler de geçmeli).

- [ ] **Step 10: Lint, tip, commit**

```bash
npx eslint --fix src/test-utils src/database src/common/customer src/common/ledger src/ledger/types src/ledger/ledger.service.ts src/ledger/ledger.session.spec.ts
npx tsc --noEmit -p tsconfig.json
git add src/test-utils/global-setup.ts src/test-utils/global-teardown.ts src/test-utils/test-mongo.ts src/test-utils/fake-database.ts src/database/database.service.ts src/common/customer/customer.constants.ts src/common/ledger/ledger.constants.ts src/ledger/types/ledger.types.ts src/ledger/ledger.service.ts src/ledger/ledger.session.spec.ts
git commit -m "feat(api): defter icin transaction, ters kayit ve yeni hareket tipleri"
```

---

### Task 2: Fatura hesap motoru ve GİB kod tabloları

**Files:**
- Create: `src/common/invoice/invoice.constants.ts`
- Create: `src/common/invoice/gib-codes.ts`
- Create: `src/common/invoice/invoice-math.ts`
- Test: `src/common/invoice/invoice-math.spec.ts`

**Interfaces:**
- Produces:
  - Sabitler: `INVOICE_DIRECTIONS`, `InvoiceDirection`, `INVOICE_TYPES`, `InvoiceType`, `INVOICE_STATUSES`, `InvoiceStatus`, `INVOICE_UNITS`, `InvoiceUnit`, `VAT_RATES`, `VatRate`, `ISSUED_STATUSES`
  - `computeInvoice(lines: MathLine[], generalDiscount: number): InvoiceComputation`
  - `validateInvoiceRules(input: RuleInput): string | null`
  - `WITHHOLDING_CODES`, `EXEMPTION_CODES`, `SPECIAL_BASE_CODES`: `GibCode[]`; `findGibCode(list, code)`
  - Tipler: `MathLine`, `LineAmounts`, `InvoiceTotals`, `InvoiceComputation`

- [ ] **Step 1: Sabitler**

`src/common/invoice/invoice.constants.ts`:

```ts
export const INVOICE_DIRECTIONS = ['satis', 'alis'] as const;
export type InvoiceDirection = (typeof INVOICE_DIRECTIONS)[number];

/** UBL-TR InvoiceTypeCode karsiliklari. */
export const INVOICE_TYPES = [
  'SATIS',
  'IADE',
  'TEVKIFAT',
  'ISTISNA',
  'OZELMATRAH',
] as const;
export type InvoiceType = (typeof INVOICE_TYPES)[number];

export const INVOICE_DOCUMENT_KINDS = ['ic', 'efatura', 'earsiv'] as const;
export type InvoiceDocumentKind = (typeof INVOICE_DOCUMENT_KINDS)[number];

export const INVOICE_STATUSES = [
  'taslak',
  'kesildi',
  'gonderiliyor',
  'gonderildi',
  'kabul',
  'red',
  'hata',
  'iptal',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Defterde hareketi olan, tahsilat baglanabilen durumlar. */
export const ISSUED_STATUSES: readonly InvoiceStatus[] = [
  'kesildi',
  'gonderiliyor',
  'gonderildi',
  'kabul',
  'hata',
];

/** UBL birim kodlari: adet, kg, metre, metrekare, takim, saat, gun. */
export const INVOICE_UNITS = [
  'C62',
  'KGM',
  'MTR',
  'MTK',
  'SET',
  'HUR',
  'DAY',
] as const;
export type InvoiceUnit = (typeof INVOICE_UNITS)[number];

export const VAT_RATES = [0, 1, 10, 20] as const;
export type VatRate = (typeof VAT_RATES)[number];

export const INVOICE_SERIES_PATTERN = /^[A-Z]{3}$/;
export const DEFAULT_INVOICE_SERIES = 'IMA';

export type PaymentStatus = 'odenmedi' | 'kismi' | 'odendi';
```

- [ ] **Step 2: GİB kod tabloları**

`src/common/invoice/gib-codes.ts`:

```ts
export interface GibCode {
  code: string;
  label: string;
  /** Tevkifatta pay (x/10). Diger listelerde null. */
  defaultRate: number | null;
}

/**
 * GIB "UBL-TR Kod Listeleri" belgesinden. Liste resmi belgeyle birebir
 * dogrulanmadan yayina cikmaz (Step 3). Atolyelerde sik cikan kodlar.
 */
export const WITHHOLDING_CODES: GibCode[] = [
  { code: '601', label: 'Yapım işleri ile bu işlerle birlikte ifa edilen mühendislik-mimarlık ve etüt-proje hizmetleri', defaultRate: 4 },
  { code: '602', label: 'Etüt, plan-proje, danışmanlık, denetim ve benzeri hizmetler', defaultRate: 9 },
  { code: '603', label: 'Makine, teçhizat, demirbaş ve taşıtlara ait tadil, bakım ve onarım hizmetleri', defaultRate: 7 },
  { code: '604', label: 'Yemek servis hizmeti', defaultRate: 5 },
  { code: '605', label: 'Organizasyon hizmeti', defaultRate: 5 },
  { code: '606', label: 'İşgücü temin hizmetleri', defaultRate: 9 },
  { code: '608', label: 'Yapı denetim hizmetleri', defaultRate: 9 },
  { code: '612', label: 'Temizlik hizmeti', defaultRate: 9 },
  { code: '613', label: 'Çevre ve bahçe bakım hizmetleri', defaultRate: 9 },
  { code: '615', label: 'Baskı ve basım hizmetleri', defaultRate: 7 },
  { code: '616', label: 'Diğer hizmetler', defaultRate: 5 },
  { code: '617', label: 'Hurda metalden elde edilen külçe teslimleri', defaultRate: 7 },
  { code: '624', label: 'Yük taşımacılığı hizmeti', defaultRate: 2 },
  { code: '625', label: 'Ticari reklam hizmetleri', defaultRate: 3 },
  { code: '627', label: 'Demir-çelik ürünlerinin teslimi', defaultRate: 5 },
];

export const EXEMPTION_CODES: GibCode[] = [
  { code: '301', label: '11/1-a Mal ihracatı', defaultRate: null },
  { code: '302', label: '11/1-a Hizmet ihracatı', defaultRate: null },
  { code: '308', label: '13/a Deniz, hava ve demiryolu taşıma araçlarının teslimi', defaultRate: null },
  { code: '311', label: '14/1 Uluslararası taşımacılık', defaultRate: null },
  { code: '317', label: '17/4-s Engellilerin eğitimleri için araç-gereç teslimleri', defaultRate: null },
  { code: '350', label: 'Diğerleri', defaultRate: null },
];

export const SPECIAL_BASE_CODES: GibCode[] = [
  { code: '801', label: 'Milli Piyango, Spor Toto vb. oyunlar', defaultRate: null },
  { code: '805', label: 'Külçe altın, gümüş ve platin teslimleri', defaultRate: null },
  { code: '806', label: 'Sigara ve diğer tütün mamulleri', defaultRate: null },
  { code: '810', label: 'İkinci el motorlu kara taşıtı teslimleri', defaultRate: null },
  { code: '812', label: 'Diğer özel matrah', defaultRate: null },
];

export function findGibCode(
  list: readonly GibCode[],
  code: string | null,
): GibCode | undefined {
  return code ? list.find((item) => item.code === code) : undefined;
}
```

- [ ] **Step 3: Kodları resmi listeyle doğrula**

GİB e-Belge portalındaki güncel "UBL-TR Kod Listeleri" belgesini (ebelge.gib.gov.tr → Teknik Kılavuzlar) aç. `WITHHOLDING_CODES` kod/oranlarını, `EXEMPTION_CODES` ve `SPECIAL_BASE_CODES` kod/açıklamalarını karşılaştır; farklı olanları düzelt, belgede olmayanı sil. Belgenin sürümünü ve tarihini dosyanın üst yorumuna yaz (`// Kaynak: UBL-TR Kod Listeleri vX.Y, GG.AA.YYYY`). Erişilemiyorsa task'ı DONE_WITH_CONCERNS olarak raporla — tablo uydurulmaz.

- [ ] **Step 4: Failing test**

`src/common/invoice/invoice-math.spec.ts`:

```ts
import { computeInvoice, MathLine, validateInvoiceRules } from './invoice-math';

const line = (overrides: Partial<MathLine> = {}): MathLine => ({
  quantity: 1,
  unitPrice: 10000,
  discountRate: 0,
  vatRate: 20,
  withholdingRate: null,
  specialBase: null,
  ...overrides,
});

describe('computeInvoice', () => {
  it('tek kalem: miktar x fiyat, %20 KDV', () => {
    const result = computeInvoice([line({ quantity: 2 })], 0);

    expect(result.lines[0]).toEqual({
      gross: 20000,
      lineDiscount: 0,
      generalDiscountShare: 0,
      net: 20000,
      vatBase: 20000,
      vat: 4000,
      withholding: 0,
    });
    expect(result.totals.payable).toBe(24000);
  });

  it('ondalik miktari kurusa yuvarlar', () => {
    const result = computeInvoice([line({ quantity: 1.5, unitPrice: 333 })], 0);
    expect(result.lines[0].gross).toBe(500);
  });

  it('satir iskontosu', () => {
    const result = computeInvoice([line({ discountRate: 10 })], 0);
    expect(result.lines[0].lineDiscount).toBe(1000);
    expect(result.totals.taxBase).toBe(9000);
    expect(result.totals.vat).toBe(1800);
  });

  it('genel iskontoyu oranla dagitir, artan kurus son satira', () => {
    const result = computeInvoice(
      [line({ unitPrice: 10000 }), line({ unitPrice: 20000 })],
      1000,
    );

    expect(result.lines.map((l) => l.generalDiscountShare)).toEqual([333, 667]);
    expect(result.lines.map((l) => l.net)).toEqual([9667, 19333]);
    expect(result.totals.discount).toBe(1000);
    expect(result.totals.taxBase).toBe(29000);
  });

  it('genel iskonto toplamdan buyukse hata', () => {
    expect(() => computeInvoice([line()], 10001)).toThrow(
      'Genel iskonto fatura tutarını aşamaz',
    );
  });

  it('KDV oran kirilimi orana gore sirali', () => {
    const result = computeInvoice(
      [line({ vatRate: 20 }), line({ vatRate: 1 }), line({ vatRate: 20 })],
      0,
    );

    expect(result.totals.vatByRate).toEqual([
      { rate: 1, base: 10000, vat: 100 },
      { rate: 20, base: 20000, vat: 4000 },
    ]);
    expect(result.totals.vat).toBe(4100);
  });

  it('tevkifat: KDV x pay/10, odenecekten duser', () => {
    const result = computeInvoice([line({ withholdingRate: 5 })], 0);

    expect(result.totals.vat).toBe(2000);
    expect(result.totals.withholding).toBe(1000);
    expect(result.totals.payable).toBe(11000);
  });

  it('ozel matrah: KDV ozel matrahtan hesaplanir', () => {
    const result = computeInvoice([line({ specialBase: 4000 })], 0);

    expect(result.lines[0].vat).toBe(800);
    expect(result.totals.payable).toBe(10800);
  });
});

describe('validateInvoiceRules', () => {
  const base = {
    type: 'SATIS' as const,
    refInvoiceId: null,
    lines: [
      {
        vatRate: 20,
        vatExemptionCode: null,
        withholdingCode: null,
        withholdingRate: null,
        specialBase: null,
        specialBaseCode: null,
      },
    ],
  };

  it('kalemsiz fatura gecersiz', () => {
    expect(validateInvoiceRules({ ...base, lines: [] })).toBe(
      'Faturada en az bir kalem olmalı',
    );
  });

  it('TEVKIFAT turunde en az bir satirda tevkifat zorunlu', () => {
    expect(validateInvoiceRules({ ...base, type: 'TEVKIFAT' })).toBe(
      'Tevkifatlı faturada en az bir kalemde tevkifat kodu olmalı',
    );
  });

  it('tevkifat kodu SATIS turunde kullanilamaz', () => {
    expect(
      validateInvoiceRules({
        ...base,
        lines: [{ ...base.lines[0], withholdingCode: '603', withholdingRate: 7 }],
      }),
    ).toBe('Tevkifat kodu yalnızca tevkifatlı faturada kullanılır');
  });

  it('ISTISNA turunde %0 KDV satirinda istisna kodu zorunlu', () => {
    expect(
      validateInvoiceRules({
        ...base,
        type: 'ISTISNA',
        lines: [{ ...base.lines[0], vatRate: 0 }],
      }),
    ).toBe('KDV %0 olan kalemlerde istisna kodu seçilmeli');
  });

  it('IADE turunde iade edilen fatura zorunlu', () => {
    expect(validateInvoiceRules({ ...base, type: 'IADE' })).toBe(
      'İade faturasında iade edilen fatura seçilmeli',
    );
  });

  it('OZELMATRAH turunde ozel matrah ve kodu zorunlu', () => {
    expect(validateInvoiceRules({ ...base, type: 'OZELMATRAH' })).toBe(
      'Özel matrahlı faturada her kalemde özel matrah tutarı ve kodu olmalı',
    );
  });

  it('gecerli SATIS', () => {
    expect(validateInvoiceRules(base)).toBeNull();
  });
});
```

- [ ] **Step 5: Kırmızı**

Run: `npx jest src/common/invoice`
Expected: FAIL — `Cannot find module './invoice-math'`.

- [ ] **Step 6: Uygulama**

`src/common/invoice/invoice-math.ts`:

```ts
import { InvoiceType } from './invoice.constants';

/** Tum tutarlar kurus cinsinden tam sayi. */
export interface MathLine {
  quantity: number;
  unitPrice: number;
  /** %, 0-100 */
  discountRate: number;
  vatRate: number;
  /** Tevkifat payi (x/10); yoksa null. */
  withholdingRate: number | null;
  /** Ozel matrah (kurus); yoksa null. */
  specialBase: number | null;
}

export interface LineAmounts {
  gross: number;
  lineDiscount: number;
  generalDiscountShare: number;
  net: number;
  vatBase: number;
  vat: number;
  withholding: number;
}

export interface InvoiceTotals {
  lineExtension: number;
  discount: number;
  taxBase: number;
  vatByRate: { rate: number; base: number; vat: number }[];
  vat: number;
  withholding: number;
  payable: number;
}

export interface InvoiceComputation {
  lines: LineAmounts[];
  totals: InvoiceTotals;
}

function roundKurus(value: number): number {
  return Math.round(value);
}

/**
 * Fatura tutarlarini hesaplar. Yuvarlama satir bazinda yapilir; toplamlar
 * yuvarlanmis satirlarin toplamidir (GIB belgesindeki toplamlarla tutarli).
 */
export function computeInvoice(
  lines: MathLine[],
  generalDiscount: number,
): InvoiceComputation {
  const partial = lines.map((line) => {
    const gross = roundKurus(line.quantity * line.unitPrice);
    const lineDiscount = roundKurus((gross * line.discountRate) / 100);
    return { line, gross, lineDiscount, afterLine: gross - lineDiscount };
  });

  const sumAfter = partial.reduce((sum, row) => sum + row.afterLine, 0);
  if (generalDiscount > sumAfter) {
    throw new RangeError('Genel iskonto fatura tutarını aşamaz');
  }

  // Oransal pay asagi yuvarlanir; artan kurus tutari olan son satira.
  const shares = partial.map((row) =>
    sumAfter === 0
      ? 0
      : Math.floor((generalDiscount * row.afterLine) / sumAfter),
  );
  const remainder = generalDiscount - shares.reduce((a, b) => a + b, 0);
  const lastWithAmount = partial.map((row) => row.afterLine > 0).lastIndexOf(true);
  if (remainder > 0 && lastWithAmount >= 0) {
    shares[lastWithAmount] += remainder;
  }

  const amounts: LineAmounts[] = partial.map((row, index) => {
    const net = row.afterLine - shares[index];
    const vatBase = row.line.specialBase ?? net;
    const vat = roundKurus((vatBase * row.line.vatRate) / 100);
    const withholding =
      row.line.withholdingRate === null
        ? 0
        : roundKurus((vat * row.line.withholdingRate) / 10);
    return {
      gross: row.gross,
      lineDiscount: row.lineDiscount,
      generalDiscountShare: shares[index],
      net,
      vatBase,
      vat,
      withholding,
    };
  });

  const byRate = new Map<number, { rate: number; base: number; vat: number }>();
  amounts.forEach((amount, index) => {
    const rate = lines[index].vatRate;
    const bucket = byRate.get(rate) ?? { rate, base: 0, vat: 0 };
    bucket.base += amount.vatBase;
    bucket.vat += amount.vat;
    byRate.set(rate, bucket);
  });

  const sum = (pick: (amount: LineAmounts) => number) =>
    amounts.reduce((total, amount) => total + pick(amount), 0);

  const taxBase = sum((a) => a.net);
  const vat = sum((a) => a.vat);
  const withholding = sum((a) => a.withholding);

  return {
    lines: amounts,
    totals: {
      lineExtension: sum((a) => a.gross),
      discount: sum((a) => a.lineDiscount) + generalDiscount,
      taxBase,
      vatByRate: [...byRate.values()].sort((a, b) => a.rate - b.rate),
      vat,
      withholding,
      payable: taxBase + vat - withholding,
    },
  };
}

export interface RuleLine {
  vatRate: number;
  vatExemptionCode: string | null;
  withholdingCode: string | null;
  withholdingRate: number | null;
  specialBase: number | null;
  specialBaseCode: string | null;
}

export interface RuleInput {
  type: InvoiceType;
  refInvoiceId: unknown;
  lines: RuleLine[];
}

/** Ture ozgu kurallar. Gecerliyse null, degilse kullaniciya gosterilecek mesaj. */
export function validateInvoiceRules(input: RuleInput): string | null {
  const { type, lines } = input;

  if (lines.length === 0) {
    return 'Faturada en az bir kalem olmalı';
  }

  const hasWithholding = lines.some((line) => line.withholdingCode !== null);
  if (type === 'TEVKIFAT' && !hasWithholding) {
    return 'Tevkifatlı faturada en az bir kalemde tevkifat kodu olmalı';
  }
  if (type !== 'TEVKIFAT' && hasWithholding) {
    return 'Tevkifat kodu yalnızca tevkifatlı faturada kullanılır';
  }
  if (
    lines.some(
      (line) => (line.withholdingCode === null) !== (line.withholdingRate === null),
    )
  ) {
    return 'Tevkifat kodu ve oranı birlikte girilmeli';
  }

  if (
    type === 'ISTISNA' &&
    lines.some((line) => line.vatRate === 0 && !line.vatExemptionCode)
  ) {
    return 'KDV %0 olan kalemlerde istisna kodu seçilmeli';
  }

  if (type === 'IADE' && !input.refInvoiceId) {
    return 'İade faturasında iade edilen fatura seçilmeli';
  }

  if (
    type === 'OZELMATRAH' &&
    lines.some((line) => line.specialBase === null || !line.specialBaseCode)
  ) {
    return 'Özel matrahlı faturada her kalemde özel matrah tutarı ve kodu olmalı';
  }
  if (type !== 'OZELMATRAH' && lines.some((line) => line.specialBase !== null)) {
    return 'Özel matrah yalnızca özel matrahlı faturada kullanılır';
  }

  return null;
}
```

- [ ] **Step 7: Yeşil**

Run: `npx jest src/common/invoice`
Expected: PASS (15 test).

- [ ] **Step 8: Commit**

```bash
npx eslint --fix src/common/invoice
git add src/common/invoice
git commit -m "feat(api): fatura hesap motoru ve GIB kod tablolari"
```

---

### Task 3: Firma fatura bilgileri

**Files:**
- Modify: `src/organizations/types/organization.types.ts`
- Create: `src/organizations/dto/update-billing.dto.ts`
- Modify: `src/organizations/organizations.service.ts`, `src/organizations/organizations.controller.ts`
- Test: `src/organizations/organizations.billing.spec.ts`

**Interfaces:**
- Produces:
  - `OrganizationBilling` tipi; `OrganizationDocument.billing?: OrganizationBilling | null`; `OrganizationResponse.billing: OrganizationBilling | null`
  - `OrganizationsService.updateBilling(id: ObjectId, input: OrganizationBilling): Promise<OrganizationDocument>`
  - `isBillingComplete(billing: OrganizationBilling | null | undefined): billing is OrganizationBilling` (`organization.types.ts` içinde)
  - `PATCH /organizations/me/billing` (owner)

- [ ] **Step 1: Tipler**

`src/organizations/types/organization.types.ts`'e ekle:

```ts
/** Faturanin satici blogu. Ayarlardan doldurulur; eksikse fatura kesilemez. */
export interface OrganizationBilling {
  legalName: string;
  /** VKN (10) veya TCKN (11) */
  taxNumber: string;
  taxOffice: string;
  address: string;
  district: string;
  city: string;
  phone: string;
  email: string;
  iban: string | null;
  /** Ic kayit fatura seri oneki, 3 buyuk harf. */
  invoiceSeries: string;
}

export function isBillingComplete(
  billing: OrganizationBilling | null | undefined,
): billing is OrganizationBilling {
  return Boolean(
    billing &&
      billing.legalName &&
      billing.taxNumber &&
      billing.taxOffice &&
      billing.address &&
      billing.city,
  );
}
```

`OrganizationDocument`'e `/** Eski kayitlarda yok. */ billing?: OrganizationBilling | null;`, `OrganizationResponse`'a `billing: OrganizationBilling | null;` ekle.

- [ ] **Step 2: DTO**

`src/organizations/dto/update-billing.dto.ts`:

```ts
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { TAX_NUMBER_PATTERN } from '../../common/customer/customer.constants';
import { INVOICE_SERIES_PATTERN } from '../../common/invoice/invoice.constants';

export class UpdateBillingDto {
  @IsString()
  @MinLength(2, { message: 'Unvan en az 2 karakter olmalı' })
  @MaxLength(200)
  legalName!: string;

  @Matches(/^(\d{10}|\d{11})$/, {
    message: 'Vergi no 10 (VKN) veya 11 (TCKN) haneli olmalı',
  })
  taxNumber!: string;

  @IsString()
  @MinLength(2, { message: 'Vergi dairesi girin' })
  @MaxLength(100)
  taxOffice!: string;

  @IsString()
  @MinLength(5, { message: 'Adres girin' })
  @MaxLength(500)
  address!: string;

  @IsString()
  @MaxLength(100)
  district!: string;

  @IsString()
  @MinLength(2, { message: 'İl girin' })
  @MaxLength(100)
  city!: string;

  @IsString()
  @MaxLength(30)
  phone!: string;

  @ValidateIf((dto: UpdateBillingDto) => dto.email !== '')
  @IsEmail({}, { message: 'Geçerli bir e-posta girin' })
  email!: string;

  @IsOptional()
  @Matches(/^TR\d{24}$/, { message: 'IBAN TR ile başlayan 26 karakter olmalı' })
  iban?: string | null;

  @Matches(INVOICE_SERIES_PATTERN, {
    message: 'Seri 3 büyük harf olmalı (ör. IMA)',
  })
  invoiceSeries!: string;
}
```

(`TAX_NUMBER_PATTERN` boşu da kabul ettiği için burada kullanılmıyor; importu ekleme.)

- [ ] **Step 3: Failing test**

`src/organizations/organizations.billing.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { OrganizationsService } from './organizations.service';
import { isBillingComplete, OrganizationBilling } from './types/organization.types';

describe('OrganizationsService fatura bilgileri', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: OrganizationsService;

  const billing: OrganizationBilling = {
    legalName: 'Usta Metal Ltd. Şti.',
    taxNumber: '1234567890',
    taxOffice: 'İkitelli',
    address: 'Demirciler Sitesi 4. Blok No:12',
    district: 'Başakşehir',
    city: 'İstanbul',
    phone: '05320000000',
    email: 'info@ustametal.test',
    iban: null,
    invoiceSeries: 'UST',
  };

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    service = new OrganizationsService({
      getCatalogDb: () => db,
    } as unknown as DatabaseService);
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  it('kaydeder ve yanitta doner', async () => {
    const org = await service.create('Usta Metal');
    const updated = await service.updateBilling(org._id, billing);

    expect(service.toResponse(updated).billing).toEqual(billing);
  });

  it('eski kayitta billing null doner', async () => {
    const org = await service.create('Eski Firma');
    expect(service.toResponse(org).billing).toBeNull();
  });

  it('isBillingComplete zorunlu alanlara bakar', () => {
    expect(isBillingComplete(billing)).toBe(true);
    expect(isBillingComplete({ ...billing, taxOffice: '' })).toBe(false);
    expect(isBillingComplete(null)).toBe(false);
  });

  it('olmayan firma icin NotFound', async () => {
    await expect(service.updateBilling(new ObjectId(), billing)).rejects.toThrow(
      'Firma bulunamadı',
    );
  });
});
```


- [ ] **Step 4: Kırmızı**

Run: `npx jest src/organizations/organizations.billing.spec.ts`
Expected: FAIL — `service.updateBilling is not a function`.

- [ ] **Step 5: Servis + controller**

`organizations.service.ts` — `updateProcessSteps` altına:

```ts
  async updateBilling(
    id: ObjectId,
    billing: OrganizationBilling,
  ): Promise<OrganizationDocument> {
    const result = await this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION)
      .findOneAndUpdate(
        { _id: id },
        { $set: { billing, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );

    if (!result) {
      throw new NotFoundException('Firma bulunamadı');
    }

    return this.withProcessDefaults(result);
  }
```

`toResponse()` dönüşüne `billing: organization.billing ?? null,` ekle. `OrganizationBilling` importunu ekle.

`organizations.controller.ts` — `updateProcessSteps` altına:

```ts
  @Patch('me/billing')
  @UseGuards(OwnerGuard)
  async updateBilling(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: UpdateBillingDto,
  ) {
    const organization = await this.organizationsService.updateBilling(
      new ObjectId(authUser.organizationId),
      {
        legalName: dto.legalName.trim(),
        taxNumber: dto.taxNumber,
        taxOffice: dto.taxOffice.trim(),
        address: dto.address.trim(),
        district: dto.district.trim(),
        city: dto.city.trim(),
        phone: dto.phone.trim(),
        email: dto.email.trim(),
        iban: dto.iban || null,
        invoiceSeries: dto.invoiceSeries,
      },
    );

    return this.organizationsService.toResponse(organization);
  }
```

- [ ] **Step 6: Yeşil + commit**

Run: `npx jest src/organizations` → PASS.

```bash
npx eslint --fix src/organizations
git add src/organizations
git commit -m "feat(api): firma fatura bilgileri (PATCH /organizations/me/billing)"
```

---

### Task 4: Cari kart fatura alanları

**Files:**
- Modify: `src/customers/types/customer.types.ts`, `src/customers/dto/create-customer.dto.ts`, `src/customers/dto/update-customer.dto.ts`, `src/customers/customers.service.ts`, `src/customers/customers.controller.ts`
- Test: `src/customers/customers.billing-fields.spec.ts`

**Interfaces:**
- Produces: `CustomerDocument`/`CustomerResponse`/`CreateCustomerInput`/`UpdateCustomerInput` yeni alanlar: `taxOffice: string; district: string; email: string; paymentTermDays: number | null` (Document'te opsiyonel `?`, okurken `''`/`null`).

- [ ] **Step 1: Failing test**

`src/customers/customers.billing-fields.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { LedgerService } from '../ledger/ledger.service';
import { CUSTOMERS_COLLECTION } from './documents/customer.document';
import { CustomersService } from './customers.service';

describe('CustomersService fatura alanlari', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: CustomersService;
  const organizationId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    const database = fakeDatabase(client, db);
    service = new CustomersService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  it('yeni alanlari kaydeder ve doner', async () => {
    const doc = await service.create({
      organizationId,
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      phone: '',
      city: 'Ankara',
      address: 'Ostim',
      taxNumber: '1111111111',
      taxOffice: 'Ostim',
      district: 'Yenimahalle',
      email: 'muhasebe@yapi.test',
      paymentTermDays: 30,
      note: null,
    });

    const response = service.toResponse(doc);
    expect(response.taxOffice).toBe('Ostim');
    expect(response.district).toBe('Yenimahalle');
    expect(response.email).toBe('muhasebe@yapi.test');
    expect(response.paymentTermDays).toBe(30);

    const updated = await service.update(organizationId, doc._id, {
      paymentTermDays: null,
    });
    expect(service.toResponse(updated).paymentTermDays).toBeNull();
  });

  it('eski kayitta bos deger doner', async () => {
    const _id = new ObjectId();
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id,
      organizationId,
      code: 'CR-9999',
      name: 'Eski',
      type: 'musteri',
      phone: '',
      city: '',
      taxNumber: '',
      balance: 0,
      note: null,
      transactions: [],
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const response = service.toResponse(
      await service.findById(organizationId, _id),
    );
    expect(response.taxOffice).toBe('');
    expect(response.paymentTermDays).toBeNull();
  });
});
```

- [ ] **Step 2: Kırmızı** — Run: `npx jest src/customers/customers.billing-fields.spec.ts` → FAIL (tip hatası / alan yok).

- [ ] **Step 3: Tipler**

`customer.types.ts`: `CustomerDocument`'e (address altına)

```ts
  /** Fatura alanlari; eski kayitlarda yok. */
  taxOffice?: string;
  district?: string;
  email?: string;
  /** Varsayilan vade (gun). Fatura formunda vade tarihini doldurur. */
  paymentTermDays?: number | null;
```

`CustomerResponse` ve `CreateCustomerInput`'a zorunlu `taxOffice: string; district: string; email: string; paymentTermDays: number | null;`, `UpdateCustomerInput`'a aynılarını opsiyonel (`?`) ekle.

- [ ] **Step 4: DTO'lar**

`create-customer.dto.ts` sonuna (mevcut importlara `IsEmail, IsInt, Max, Min, ValidateIf` ve `Type` ekle):

```ts
  @IsOptional()
  @IsString()
  @MaxLength(100)
  taxOffice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  district?: string;

  @IsOptional()
  @ValidateIf((dto: { email?: string }) => Boolean(dto.email))
  @IsEmail({}, { message: 'Geçerli bir e-posta girin' })
  email?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Vade gün sayısı tam sayı olmalı' })
  @Min(0)
  @Max(365)
  paymentTermDays?: number | null;
```

`update-customer.dto.ts` aynı dört alanı aynı dekoratörlerle alır (dosya `PartialType` kullanıyorsa ek iş gerekmez — kontrol et).

- [ ] **Step 5: Servis ve controller**

`customers.service.ts`:
- `create()` içindeki insert dokümanına `taxOffice: input.taxOffice, district: input.district, email: input.email, paymentTermDays: input.paymentTermDays,` ekle.
- `update()` `$set` kurulumunda diğer alanlar nasıl ekleniyorsa (`if (input.x !== undefined) set.x = ...`) dört alan için aynısını yap.
- `toResponse()` dönüşüne:

```ts
      taxOffice: doc.taxOffice ?? '',
      district: doc.district ?? '',
      email: doc.email ?? '',
      paymentTermDays: doc.paymentTermDays ?? null,
```

`customers.controller.ts`:
- `create`: `taxOffice: dto.taxOffice ?? '', district: dto.district ?? '', email: dto.email ?? '', paymentTermDays: dto.paymentTermDays ?? null,`
- `update`: `taxOffice: dto.taxOffice, district: dto.district, email: dto.email, paymentTermDays: dto.paymentTermDays,`

- [ ] **Step 6: Yeşil + commit**

Run: `npx jest src/customers` → PASS.

```bash
npx eslint --fix src/customers
git add src/customers
git commit -m "feat(api): cari karta vergi dairesi, ilce, e-posta ve vade alanlari"
```

---

### Task 5: Fatura modülü — taslak CRUD ve liste

**Files:**
- Create: `src/invoices/documents/invoice.document.ts`
- Create: `src/invoices/types/invoice.types.ts`
- Create: `src/invoices/dto/save-invoice.dto.ts`, `src/invoices/dto/list-invoices.dto.ts`
- Create: `src/invoices/invoices.service.ts`, `src/invoices/invoices.controller.ts`, `src/invoices/invoices.module.ts`
- Modify: `src/app.module.ts`, `src/database/database.service.ts` (indexler)
- Create: `src/invoices/test-fixtures.ts` (spec dosyalari arasinda paylasilan `testLine`; spec'ten spec import edilmez, yoksa testler iki kez kosar)
- Test: `src/invoices/invoices.drafts.spec.ts`

**Interfaces:**
- Consumes: Task 2 sabitleri ve `computeInvoice`, `validateInvoiceRules`; Task 1 `fakeDatabase`.
- Produces:
  - `INVOICES_COLLECTION = 'invoices'`, `COUNTERS_COLLECTION = 'counters'`
  - `InvoiceDocument`, `InvoiceLineDocument`, `InvoiceParty`, `InvoiceResponse`, `SaveInvoiceInput`, `InvoiceListFilters`
  - `InvoicesService`: `createDraft(input: SaveInvoiceInput)`, `updateDraft(orgId, id, input: SaveInvoiceInput)`, `deleteDraft(orgId, id)`, `findById(orgId, id)`, `list(orgId, filters)`, `toResponse(doc)`
  - `paymentStatusOf(doc: Pick<InvoiceDocument,'paidAmount'|'totals'>): PaymentStatus`

- [ ] **Step 1: Doküman ve tipler**

`src/invoices/documents/invoice.document.ts`:

```ts
export const INVOICES_COLLECTION = 'invoices';
export const COUNTERS_COLLECTION = 'counters';
```

`src/invoices/types/invoice.types.ts`:

```ts
import { ObjectId } from 'mongodb';
import { Currency } from '../../common/customer/customer.constants';
import {
  InvoiceDirection,
  InvoiceDocumentKind,
  InvoiceStatus,
  InvoiceType,
  InvoiceUnit,
  PaymentStatus,
  VatRate,
} from '../../common/invoice/invoice.constants';
import { InvoiceTotals, LineAmounts } from '../../common/invoice/invoice-math';
import { PaginationInput } from '../../common/pagination/pagination';

export interface InvoiceLineDocument {
  id: string;
  productId: ObjectId | null;
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  /** kurus */
  unitPrice: number;
  discountRate: number;
  vatRate: VatRate;
  vatExemptionCode: string | null;
  withholdingCode: string | null;
  withholdingRate: number | null;
  specialBase: number | null;
  specialBaseCode: string | null;
  /** Sunucu hesaplar. */
  amounts: LineAmounts;
}

export interface InvoiceParty {
  name: string;
  taxNumber: string;
  taxOffice: string;
  address: string;
  district: string;
  city: string;
  email: string;
}

export interface InvoiceDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  direction: InvoiceDirection;
  type: InvoiceType;
  documentKind: InvoiceDocumentKind;
  status: InvoiceStatus;
  number: string | null;
  uuid: string | null;
  customerId: ObjectId;
  /** Taslakta carinin o anki bilgisi; kesilince dondurulur. */
  party: InvoiceParty;
  issueDate: Date;
  dueDate: Date | null;
  currency: Currency;
  exchangeRate: number | null;
  lines: InvoiceLineDocument[];
  /** Genel iskonto, kurus. */
  discountTotal: number;
  totals: InvoiceTotals;
  /** Baglanan tahsilat/odeme toplami (kurus); payments ile ayni transaction'da guncellenir. */
  paidAmount: number;
  workOrderId: ObjectId | null;
  /** Teklif onayindan uretilen taslakta onayli teklif id'si. */
  quoteId: string | null;
  refInvoiceId: ObjectId | null;
  note: string | null;
  ledgerEntryId: string | null;
  issuedAt: Date | null;
  cancelledAt: Date | null;
  createdBy: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InvoiceLineInput {
  productId: string | null;
  description: string;
  quantity: number;
  unit: InvoiceUnit;
  unitPrice: number;
  discountRate: number;
  vatRate: VatRate;
  vatExemptionCode: string | null;
  withholdingCode: string | null;
  withholdingRate: number | null;
  specialBase: number | null;
  specialBaseCode: string | null;
}

export interface SaveInvoiceInput {
  organizationId: ObjectId;
  direction: InvoiceDirection;
  type: InvoiceType;
  customerId: ObjectId;
  issueDate: Date;
  dueDate: Date | null;
  currency: Currency;
  exchangeRate: number | null;
  lines: InvoiceLineInput[];
  discountTotal: number;
  workOrderId: ObjectId | null;
  refInvoiceId: ObjectId | null;
  note: string | null;
  actorName: string;
}

export interface InvoiceListFilters extends PaginationInput {
  direction?: InvoiceDirection;
  status?: InvoiceStatus;
  customerId?: ObjectId;
  workOrderId?: ObjectId;
  paymentStatus?: PaymentStatus | 'gecikmis';
  from?: Date;
  to?: Date;
  search?: string;
}

export interface InvoiceLineResponse
  extends Omit<InvoiceLineDocument, 'productId'> {
  productId: string | null;
}

export interface InvoiceResponse {
  id: string;
  direction: InvoiceDirection;
  type: InvoiceType;
  documentKind: InvoiceDocumentKind;
  status: InvoiceStatus;
  number: string | null;
  customerId: string;
  party: InvoiceParty;
  issueDate: string;
  dueDate: string | null;
  currency: Currency;
  exchangeRate: number | null;
  lines: InvoiceLineResponse[];
  discountTotal: number;
  totals: InvoiceTotals;
  paidAmount: number;
  remaining: number;
  paymentStatus: PaymentStatus;
  overdue: boolean;
  workOrderId: string | null;
  quoteId: string | null;
  refInvoiceId: string | null;
  note: string | null;
  issuedAt: string | null;
  cancelledAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
```

- [ ] **Step 2: DTO'lar**

`src/invoices/dto/save-invoice.dto.ts`:

```ts
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CURRENCIES, Currency } from '../../common/customer/customer.constants';
import {
  INVOICE_DIRECTIONS,
  INVOICE_TYPES,
  INVOICE_UNITS,
  InvoiceDirection,
  InvoiceType,
  InvoiceUnit,
  VAT_RATES,
  VatRate,
} from '../../common/invoice/invoice.constants';

export class InvoiceLineDto {
  @IsOptional()
  @IsMongoId()
  productId?: string | null;

  @IsString()
  @MinLength(1, { message: 'Kalem açıklaması girin' })
  @MaxLength(300)
  description!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Miktar en fazla 3 ondalık' })
  @Min(0.001, { message: 'Miktar 0’dan büyük olmalı' })
  quantity!: number;

  @IsIn(INVOICE_UNITS, { message: 'Geçersiz birim' })
  unit!: InvoiceUnit;

  /** kurus */
  @Type(() => Number)
  @IsInt({ message: 'Birim fiyat kuruş cinsinden tam sayı olmalı' })
  @Min(0)
  unitPrice!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  discountRate!: number;

  @Type(() => Number)
  @IsIn(VAT_RATES, { message: 'KDV oranı 0, 1, 10 veya 20 olmalı' })
  vatRate!: VatRate;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  vatExemptionCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  withholdingCode?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  withholdingRate?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  specialBase?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  specialBaseCode?: string | null;
}

export class SaveInvoiceDto {
  @IsIn(INVOICE_DIRECTIONS)
  direction!: InvoiceDirection;

  @IsIn(INVOICE_TYPES, { message: 'Geçersiz fatura türü' })
  type!: InvoiceType;

  @IsMongoId({ message: 'Cari seçin' })
  customerId!: string;

  @IsDateString({}, { message: 'Fatura tarihi geçersiz' })
  issueDate!: string;

  @IsOptional()
  @IsDateString({}, { message: 'Vade tarihi geçersiz' })
  dueDate?: string | null;

  @IsIn(CURRENCIES)
  currency!: Currency;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate?: number | null;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines!: InvoiceLineDto[];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountTotal!: number;

  @IsOptional()
  @IsMongoId()
  workOrderId?: string | null;

  @IsOptional()
  @IsMongoId()
  refInvoiceId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}
```

`src/invoices/dto/list-invoices.dto.ts`:

```ts
import {
  IsDateString,
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  INVOICE_DIRECTIONS,
  INVOICE_STATUSES,
  InvoiceDirection,
  InvoiceStatus,
  PaymentStatus,
} from '../../common/invoice/invoice.constants';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListInvoicesDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(INVOICE_DIRECTIONS)
  direction?: InvoiceDirection;

  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @IsOptional()
  @IsMongoId()
  customerId?: string;

  @IsOptional()
  @IsMongoId()
  workOrderId?: string;

  @IsOptional()
  @IsIn(['odenmedi', 'kismi', 'odendi', 'gecikmis'])
  paymentStatus?: PaymentStatus | 'gecikmis';

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
```

- [ ] **Step 3: Failing test**

`src/invoices/test-fixtures.ts`:

```ts
import { InvoiceLineInput } from './types/invoice.types';

export const testLine = (
  overrides: Partial<InvoiceLineInput> = {},
): InvoiceLineInput => ({
  productId: null,
  description: 'Ferforje korkuluk',
  quantity: 2,
  unit: 'MTR',
  unitPrice: 150000,
  discountRate: 0,
  vatRate: 20,
  vatExemptionCode: null,
  withholdingCode: null,
  withholdingRate: null,
  specialBase: null,
  specialBaseCode: null,
  ...overrides,
});
```

`src/invoices/invoices.drafts.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { INVOICES_COLLECTION } from './documents/invoice.document';
import { InvoicesService } from './invoices.service';
import { testLine } from './test-fixtures';
import { SaveInvoiceInput } from './types/invoice.types';

describe('InvoicesService taslaklar', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: InvoicesService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();

  const input = (overrides: Partial<SaveInvoiceInput> = {}): SaveInvoiceInput => ({
    organizationId,
    direction: 'satis',
    type: 'SATIS',
    customerId,
    issueDate: new Date('2026-10-01'),
    dueDate: null,
    currency: 'TRY',
    exchangeRate: null,
    lines: [testLine()],
    discountTotal: 0,
    workOrderId: null,
    refInvoiceId: null,
    note: null,
    actorName: 'Patron',
    ...overrides,
  });

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    const database = fakeDatabase(client, db);
    service = new InvoicesService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(INVOICES_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      taxNumber: '1111111111',
      taxOffice: 'Ostim',
      address: 'Ostim OSB',
      district: 'Yenimahalle',
      city: 'Ankara',
      email: '',
      paymentTermDays: 30,
      balance: 0,
      deletedAt: null,
    });
  });

  it('taslagi sunucu toplamlariyla olusturur', async () => {
    const doc = await service.createDraft(input());

    expect(doc.status).toBe('taslak');
    expect(doc.number).toBeNull();
    expect(doc.totals.taxBase).toBe(300000);
    expect(doc.totals.vat).toBe(60000);
    expect(doc.totals.payable).toBe(360000);
    expect(doc.party.name).toBe('Yapı A.Ş.');
    expect(doc.lines[0].amounts.net).toBe(300000);
    expect(doc.paidAmount).toBe(0);
  });

  it('vade verilmezse cari varsayilan vadesinden doldurur', async () => {
    const doc = await service.createDraft(input());
    expect(doc.dueDate?.toISOString().slice(0, 10)).toBe('2026-10-31');
  });

  it('tur kurali ihlalinde Turkce hata', async () => {
    await expect(
      service.createDraft(input({ type: 'TEVKIFAT' })),
    ).rejects.toThrow('Tevkifatlı faturada en az bir kalemde tevkifat kodu olmalı');
  });

  it('bilinmeyen tevkifat kodunu reddeder', async () => {
    await expect(
      service.createDraft(
        input({
          type: 'TEVKIFAT',
          lines: [testLine({ withholdingCode: '999', withholdingRate: 5 })],
        }),
      ),
    ).rejects.toThrow('Geçersiz tevkifat kodu: 999');
  });

  it('cari para birimiyle uyusmazsa reddeder', async () => {
    await expect(
      service.createDraft(input({ currency: 'USD', exchangeRate: 41.2 })),
    ).rejects.toThrow('Bu cari TRY ile çalışıyor');
  });

  it('TRY disi faturada kur zorunlu', async () => {
    await db
      .collection(CUSTOMERS_COLLECTION)
      .updateOne({ _id: customerId }, { $set: { currency: 'EUR' } });
    await expect(
      service.createDraft(input({ currency: 'EUR' })),
    ).rejects.toThrow('Döviz faturada kur girilmeli');
  });

  it('taslagi gunceller, siler; silineni bulamaz', async () => {
    const doc = await service.createDraft(input());
    const updated = await service.updateDraft(
      organizationId,
      doc._id,
      input({ lines: [testLine({ quantity: 1 })] }),
    );
    expect(updated.totals.payable).toBe(180000);

    await service.deleteDraft(organizationId, doc._id);
    await expect(service.findById(organizationId, doc._id)).rejects.toThrow(
      'Fatura bulunamadı',
    );
  });

  it('taslak olmayan faturayi guncellemez', async () => {
    const doc = await service.createDraft(input());
    await db
      .collection(INVOICES_COLLECTION)
      .updateOne({ _id: doc._id }, { $set: { status: 'kesildi' } });

    await expect(
      service.updateDraft(organizationId, doc._id, input()),
    ).rejects.toThrow('Yalnızca taslak fatura düzenlenebilir');
    await expect(service.deleteDraft(organizationId, doc._id)).rejects.toThrow(
      'Yalnızca taslak fatura silinebilir',
    );
  });

  it('liste: yon ve odeme durumu filtresi, baska org gorunmez', async () => {
    await service.createDraft(input());
    await service.createDraft(input({ direction: 'alis' }));
    await db.collection(INVOICES_COLLECTION).insertOne({
      organizationId: new ObjectId(),
      direction: 'satis',
      deletedAt: null,
    });

    const { docs, total } = await service.list(organizationId, {
      direction: 'satis',
      paymentStatus: 'odenmedi',
    });
    expect(total).toBe(1);
    expect(docs[0].direction).toBe('satis');
  });

  it('yanit: kalan ve odeme durumu turetilir', async () => {
    const doc = await service.createDraft(input());
    const response = service.toResponse({ ...doc, paidAmount: 100000 });

    expect(response.remaining).toBe(260000);
    expect(response.paymentStatus).toBe('kismi');
  });
});
```

- [ ] **Step 4: Kırmızı** — Run: `npx jest src/invoices/invoices.drafts.spec.ts` → FAIL (`Cannot find module './invoices.service'`).

- [ ] **Step 5: Servis**

`src/invoices/invoices.service.ts`:

```ts
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import {
  Currency,
  resolveCurrency,
} from '../common/customer/customer.constants';
import {
  EXEMPTION_CODES,
  findGibCode,
  SPECIAL_BASE_CODES,
  WITHHOLDING_CODES,
} from '../common/invoice/gib-codes';
import {
  ISSUED_STATUSES,
  PaymentStatus,
} from '../common/invoice/invoice.constants';
import {
  computeInvoice,
  validateInvoiceRules,
} from '../common/invoice/invoice-math';
import { resolvePagination } from '../common/pagination/pagination';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { INVOICES_COLLECTION } from './documents/invoice.document';
import {
  InvoiceDocument,
  InvoiceListFilters,
  InvoiceParty,
  InvoiceResponse,
  SaveInvoiceInput,
} from './types/invoice.types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function paymentStatusOf(
  doc: Pick<InvoiceDocument, 'paidAmount' | 'totals'>,
): PaymentStatus {
  if (doc.paidAmount <= 0) return 'odenmedi';
  if (doc.paidAmount >= doc.totals.payable) return 'odendi';
  return 'kismi';
}

export function partyFrom(customer: CustomerDocument): InvoiceParty {
  return {
    name: customer.name,
    taxNumber: customer.taxNumber ?? '',
    taxOffice: customer.taxOffice ?? '',
    address: customer.address ?? '',
    district: customer.district ?? '',
    city: customer.city ?? '',
    email: customer.email ?? '',
  };
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly ledgerService: LedgerService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<InvoiceDocument>(INVOICES_COLLECTION);
  }

  private customers() {
    return this.databaseService
      .getCatalogDb()
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION);
  }

  async findById(
    organizationId: ObjectId,
    id: ObjectId,
    session?: ClientSession,
  ): Promise<InvoiceDocument> {
    const doc = await this.collection().findOne(
      { _id: id, organizationId, deletedAt: null },
      { session },
    );
    if (!doc) {
      throw new NotFoundException('Fatura bulunamadı');
    }
    return doc;
  }

  async findCustomer(
    organizationId: ObjectId,
    customerId: ObjectId,
    session?: ClientSession,
  ): Promise<CustomerDocument> {
    const customer = await this.customers().findOne(
      { _id: customerId, organizationId, deletedAt: null },
      { session },
    );
    if (!customer) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }
    return customer;
  }

  async createDraft(input: SaveInvoiceInput): Promise<InvoiceDocument> {
    const customer = await this.findCustomer(
      input.organizationId,
      input.customerId,
    );
    const now = new Date();
    const doc: InvoiceDocument = {
      _id: new ObjectId(),
      ...this.buildBody(input, customer),
      organizationId: input.organizationId,
      documentKind: 'ic',
      status: 'taslak',
      number: null,
      uuid: null,
      paidAmount: 0,
      quoteId: null,
      ledgerEntryId: null,
      issuedAt: null,
      cancelledAt: null,
      createdBy: input.actorName,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.collection().insertOne(doc);
    return doc;
  }

  async updateDraft(
    organizationId: ObjectId,
    id: ObjectId,
    input: SaveInvoiceInput,
  ): Promise<InvoiceDocument> {
    const current = await this.findById(organizationId, id);
    if (current.status !== 'taslak') {
      throw new BadRequestException('Yalnızca taslak fatura düzenlenebilir');
    }
    const customer = await this.findCustomer(organizationId, input.customerId);

    const updated = await this.collection().findOneAndUpdate(
      { _id: id, organizationId, deletedAt: null, status: 'taslak' },
      { $set: { ...this.buildBody(input, customer), updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new BadRequestException('Yalnızca taslak fatura düzenlenebilir');
    }
    return updated;
  }

  async deleteDraft(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const current = await this.findById(organizationId, id);
    if (current.status !== 'taslak') {
      throw new BadRequestException('Yalnızca taslak fatura silinebilir');
    }
    await this.collection().updateOne(
      { _id: id, organizationId, status: 'taslak' },
      { $set: { deletedAt: new Date(), updatedAt: new Date() } },
    );
  }

  async list(
    organizationId: ObjectId,
    filters: InvoiceListFilters,
  ): Promise<{ docs: InvoiceDocument[]; total: number }> {
    const query: Filter<InvoiceDocument> = { organizationId, deletedAt: null };
    if (filters.direction) query.direction = filters.direction;
    if (filters.status) query.status = filters.status;
    if (filters.customerId) query.customerId = filters.customerId;
    if (filters.workOrderId) query.workOrderId = filters.workOrderId;
    if (filters.from || filters.to) {
      query.issueDate = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }
    if (filters.search) {
      const pattern = new RegExp(
        filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i',
      );
      query.$or = [{ number: pattern }, { 'party.name': pattern }];
    }

    // Odeme durumu: paidAmount onbellegi ile payable karsilastirilir.
    const payable = '$totals.payable';
    if (filters.paymentStatus === 'odenmedi') {
      query.paidAmount = 0;
    } else if (filters.paymentStatus === 'odendi') {
      query.$expr = { $gte: ['$paidAmount', payable] };
    } else if (filters.paymentStatus === 'kismi') {
      query.paidAmount = { $gt: 0 };
      query.$expr = { $lt: ['$paidAmount', payable] };
    } else if (filters.paymentStatus === 'gecikmis') {
      query.status = { $in: [...ISSUED_STATUSES] };
      query.dueDate = { $lt: startOfToday() };
      query.$expr = { $lt: ['$paidAmount', payable] };
    }

    const { skip, pageSize } = resolvePagination(filters);
    const [docs, total] = await Promise.all([
      this.collection()
        .find(query)
        .sort({ issueDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .toArray(),
      this.collection().countDocuments(query),
    ]);

    return { docs, total };
  }

  toResponse(doc: InvoiceDocument): InvoiceResponse {
    const remaining = Math.max(doc.totals.payable - doc.paidAmount, 0);
    const issued = ISSUED_STATUSES.includes(doc.status);

    return {
      id: doc._id.toHexString(),
      direction: doc.direction,
      type: doc.type,
      documentKind: doc.documentKind,
      status: doc.status,
      number: doc.number,
      customerId: doc.customerId.toHexString(),
      party: doc.party,
      issueDate: doc.issueDate.toISOString(),
      dueDate: doc.dueDate?.toISOString() ?? null,
      currency: doc.currency,
      exchangeRate: doc.exchangeRate,
      lines: doc.lines.map((line) => ({
        ...line,
        productId: line.productId?.toHexString() ?? null,
      })),
      discountTotal: doc.discountTotal,
      totals: doc.totals,
      paidAmount: doc.paidAmount,
      remaining,
      paymentStatus: paymentStatusOf(doc),
      overdue:
        issued &&
        remaining > 0 &&
        doc.dueDate !== null &&
        doc.dueDate < startOfToday(),
      workOrderId: doc.workOrderId?.toHexString() ?? null,
      quoteId: doc.quoteId,
      refInvoiceId: doc.refInvoiceId?.toHexString() ?? null,
      note: doc.note,
      issuedAt: doc.issuedAt?.toISOString() ?? null,
      cancelledAt: doc.cancelledAt?.toISOString() ?? null,
      createdBy: doc.createdBy,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  /** Taslak govdesi: dogrulama + sunucu hesaplari. */
  private buildBody(input: SaveInvoiceInput, customer: CustomerDocument) {
    this.assertCurrency(input.currency, input.exchangeRate, customer);

    for (const line of input.lines) {
      if (line.withholdingCode && !findGibCode(WITHHOLDING_CODES, line.withholdingCode)) {
        throw new BadRequestException(`Geçersiz tevkifat kodu: ${line.withholdingCode}`);
      }
      if (line.vatExemptionCode && !findGibCode(EXEMPTION_CODES, line.vatExemptionCode)) {
        throw new BadRequestException(`Geçersiz istisna kodu: ${line.vatExemptionCode}`);
      }
      if (line.specialBaseCode && !findGibCode(SPECIAL_BASE_CODES, line.specialBaseCode)) {
        throw new BadRequestException(`Geçersiz özel matrah kodu: ${line.specialBaseCode}`);
      }
    }

    const ruleError = validateInvoiceRules(input);
    if (ruleError) {
      throw new BadRequestException(ruleError);
    }

    let computation;
    try {
      computation = computeInvoice(input.lines, input.discountTotal);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Fatura hesaplanamadı',
      );
    }

    return {
      direction: input.direction,
      type: input.type,
      customerId: input.customerId,
      party: partyFrom(customer),
      issueDate: input.issueDate,
      dueDate: input.dueDate ?? this.defaultDueDate(input.issueDate, customer),
      currency: input.currency,
      exchangeRate: input.currency === 'TRY' ? null : input.exchangeRate,
      lines: input.lines.map((line, index) => ({
        ...line,
        id: `kl-${randomBytes(4).toString('hex')}`,
        productId: line.productId ? new ObjectId(line.productId) : null,
        amounts: computation.lines[index],
      })),
      discountTotal: input.discountTotal,
      totals: computation.totals,
      workOrderId: input.workOrderId,
      refInvoiceId: input.refInvoiceId,
      note: input.note?.trim() || null,
    };
  }

  private assertCurrency(
    currency: Currency,
    exchangeRate: number | null,
    customer: CustomerDocument,
  ): void {
    const customerCurrency = resolveCurrency(customer.currency);
    if (currency !== customerCurrency) {
      throw new BadRequestException(`Bu cari ${customerCurrency} ile çalışıyor`);
    }
    if (currency !== 'TRY' && !exchangeRate) {
      throw new BadRequestException('Döviz faturada kur girilmeli');
    }
  }

  private defaultDueDate(issueDate: Date, customer: CustomerDocument): Date | null {
    const days = customer.paymentTermDays;
    return days ? new Date(issueDate.getTime() + days * MS_PER_DAY) : null;
  }
}

function startOfToday(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}
```

Not: `ledgerService` Task 6'da kullanılır; şimdilik constructor'da durur (lint `no-unused` uyarısı verirse Task 6 ile birlikte çözülür, `private readonly` alanlar için ESLint uyarmaz).

- [ ] **Step 6: Controller ve modül**

`src/invoices/invoices.controller.ts`:

```ts
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { UsersService } from '../users/users.service';
import { ListInvoicesDto } from './dto/list-invoices.dto';
import { SaveInvoiceDto } from './dto/save-invoice.dto';
import { InvoicesService } from './invoices.service';
import { SaveInvoiceInput } from './types/invoice.types';

@Controller('invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'teklif')
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query() query: ListInvoicesDto,
  ) {
    const { docs, total } = await this.invoicesService.list(
      new ObjectId(authUser.organizationId),
      {
        direction: query.direction,
        status: query.status,
        customerId: query.customerId ? new ObjectId(query.customerId) : undefined,
        workOrderId: query.workOrderId ? new ObjectId(query.workOrderId) : undefined,
        paymentStatus: query.paymentStatus,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      },
    );

    return paginate(
      docs.map((doc) => this.invoicesService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  @Get(':id')
  async getById(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.invoicesService.toResponse(
      await this.invoicesService.findById(
        new ObjectId(authUser.organizationId),
        this.toObjectId(id),
      ),
    );
  }

  @Post()
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: SaveInvoiceDto,
  ) {
    const doc = await this.invoicesService.createDraft(
      await this.toInput(authUser, dto),
    );
    return this.invoicesService.toResponse(doc);
  }

  @Patch(':id')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SaveInvoiceDto,
  ) {
    const doc = await this.invoicesService.updateDraft(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.toInput(authUser, dto),
    );
    return this.invoicesService.toResponse(doc);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.invoicesService.deleteDraft(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  private async actorName(authUser: AuthenticatedUser): Promise<string> {
    const actor = await this.usersService.findById(new ObjectId(authUser.userId));
    return actor.name;
  }

  private async toInput(
    authUser: AuthenticatedUser,
    dto: SaveInvoiceDto,
  ): Promise<SaveInvoiceInput> {
    return {
      organizationId: new ObjectId(authUser.organizationId),
      direction: dto.direction,
      type: dto.type,
      customerId: new ObjectId(dto.customerId),
      issueDate: new Date(dto.issueDate),
      dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      currency: dto.currency,
      exchangeRate: dto.exchangeRate ?? null,
      lines: dto.lines.map((line) => ({
        productId: line.productId ?? null,
        description: line.description.trim(),
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        discountRate: line.discountRate,
        vatRate: line.vatRate,
        vatExemptionCode: line.vatExemptionCode || null,
        withholdingCode: line.withholdingCode || null,
        withholdingRate: line.withholdingRate ?? null,
        specialBase: line.specialBase ?? null,
        specialBaseCode: line.specialBaseCode || null,
      })),
      discountTotal: dto.discountTotal,
      workOrderId: dto.workOrderId ? new ObjectId(dto.workOrderId) : null,
      refInvoiceId: dto.refInvoiceId ? new ObjectId(dto.refInvoiceId) : null,
      note: dto.note ?? null,
      actorName: await this.actorName(authUser),
    };
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Fatura bulunamadı');
    }
    return new ObjectId(id);
  }
}
```

`src/invoices/invoices.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { UsersModule } from '../users/users.module';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';

@Module({
  imports: [UsersModule, LedgerModule],
  controllers: [InvoicesController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
```

`src/app.module.ts`: `import { InvoicesModule } from './invoices/invoices.module';` ve `imports` listesinde `CustomersModule` altına `InvoicesModule,`.

`src/database/database.service.ts` `ensureIndexes()` sonuna:

```ts
    await this.catalogDb
      .collection('invoices')
      .createIndex({ organizationId: 1, issueDate: -1 });
    await this.catalogDb
      .collection('invoices')
      .createIndex({ organizationId: 1, customerId: 1, status: 1 });
    await this.catalogDb
      .collection('invoices')
      .createIndex({ organizationId: 1, workOrderId: 1 });
    await this.catalogDb
      .collection('invoices')
      .createIndex(
        { organizationId: 1, number: 1 },
        { unique: true, partialFilterExpression: { number: { $type: 'string' } } },
      );
    await this.catalogDb
      .collection('counters')
      .createIndex({ organizationId: 1, key: 1 }, { unique: true });
```

- [ ] **Step 7: Yeşil + commit**

Run: `npx jest src/invoices` → PASS. `npx tsc --noEmit -p tsconfig.json` → temiz.

```bash
npx eslint --fix src/invoices src/app.module.ts src/database/database.service.ts
git add src/invoices src/app.module.ts src/database/database.service.ts
git commit -m "feat(api): fatura taslaklari, liste ve sunucu tarafli toplamlar"
```

---

### Task 6: Fatura kesme ve iptal

**Files:**
- Modify: `src/invoices/invoices.service.ts`, `src/invoices/invoices.controller.ts`
- Test: `src/invoices/invoices.issue.spec.ts`

**Interfaces:**
- Consumes: `LedgerService.post`/`reverse` (Task 1), `isBillingComplete` (Task 3), `DatabaseService.withTransaction`.
- Produces:
  - `InvoicesService.issue(orgId: ObjectId, id: ObjectId, actorName: string): Promise<InvoiceDocument>`
  - `InvoicesService.cancel(orgId: ObjectId, id: ObjectId, actorName: string): Promise<InvoiceDocument>`
  - `ledgerTypeFor(direction, type): 'fatura' | 'alis_faturasi' | 'iade_satis' | 'iade_alis'`
  - `POST /invoices/:id/issue`, `POST /invoices/:id/cancel`

- [ ] **Step 1: Failing test**

`src/invoices/invoices.issue.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { LEDGER_ENTRIES_COLLECTION } from '../ledger/documents/ledger-entry.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { COUNTERS_COLLECTION, INVOICES_COLLECTION } from './documents/invoice.document';
import { testLine } from './test-fixtures';
import { InvoicesService } from './invoices.service';
import { SaveInvoiceInput } from './types/invoice.types';

describe('InvoicesService kesme ve iptal', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: InvoicesService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();

  const input = (overrides: Partial<SaveInvoiceInput> = {}): SaveInvoiceInput => ({
    organizationId,
    direction: 'satis',
    type: 'SATIS',
    customerId,
    issueDate: new Date('2026-10-01'),
    dueDate: null,
    currency: 'TRY',
    exchangeRate: null,
    lines: [testLine()],
    discountTotal: 0,
    workOrderId: null,
    refInvoiceId: null,
    note: null,
    actorName: 'Patron',
    ...overrides,
  });

  const balance = async () =>
    (await db.collection(CUSTOMERS_COLLECTION).findOne({ _id: customerId }))
      ?.balance as number;

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    await db
      .collection(COUNTERS_COLLECTION)
      .createIndex({ organizationId: 1, key: 1 }, { unique: true });
    const database = fakeDatabase(client, db);
    service = new InvoicesService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    for (const name of [
      INVOICES_COLLECTION,
      CUSTOMERS_COLLECTION,
      LEDGER_ENTRIES_COLLECTION,
      COUNTERS_COLLECTION,
      'organizations',
    ]) {
      await db.collection(name).deleteMany({});
    }
    await db.collection('organizations').insertOne({
      _id: organizationId,
      name: 'Usta Metal',
      billing: {
        legalName: 'Usta Metal Ltd.',
        taxNumber: '1234567890',
        taxOffice: 'İkitelli',
        address: 'Demirciler Sitesi',
        district: '',
        city: 'İstanbul',
        phone: '',
        email: '',
        iban: null,
        invoiceSeries: 'UST',
      },
    });
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      taxNumber: '1111111111',
      balance: 0,
      deletedAt: null,
    });
  });

  it('keser: numara alir, deftere TL yazar, cari bilgisini dondurur', async () => {
    const draft = await service.createDraft(input());
    const issued = await service.issue(organizationId, draft._id, 'Patron');

    expect(issued.status).toBe('kesildi');
    expect(issued.number).toBe('UST2026000000001');
    expect(issued.issuedAt).toBeInstanceOf(Date);
    expect(await balance()).toBe(3600);

    const entry = await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .findOne({ id: issued.ledgerEntryId });
    expect(entry?.type).toBe('fatura');
    expect(entry?.source).toBe('invoice');
    expect(entry?.invoiceId).toEqual(draft._id);

    await db
      .collection(CUSTOMERS_COLLECTION)
      .updateOne({ _id: customerId }, { $set: { name: 'Yeni Ad' } });
    const again = await service.findById(organizationId, draft._id);
    expect(again.party.name).toBe('Yapı A.Ş.');
  });

  it('numaralar ardisik', async () => {
    const a = await service.createDraft(input());
    const b = await service.createDraft(input());
    await service.issue(organizationId, a._id, 'Patron');
    const second = await service.issue(organizationId, b._id, 'Patron');
    expect(second.number).toBe('UST2026000000002');
  });

  it('alis faturasi bakiyeyi eksiye ceker', async () => {
    const draft = await service.createDraft(input({ direction: 'alis' }));
    await service.issue(organizationId, draft._id, 'Patron');
    expect(await balance()).toBe(-3600);
  });

  it('firma fatura bilgisi eksikse kesmez', async () => {
    await db
      .collection('organizations')
      .updateOne({ _id: organizationId }, { $set: { billing: null } });
    const draft = await service.createDraft(input());

    await expect(service.issue(organizationId, draft._id, 'Patron')).rejects.toThrow(
      'Fatura kesmek için önce Ayarlar > Fatura bilgileri bölümünü doldurun',
    );
  });

  it('kesilmis faturayi tekrar kesmez', async () => {
    const draft = await service.createDraft(input());
    await service.issue(organizationId, draft._id, 'Patron');
    await expect(service.issue(organizationId, draft._id, 'Patron')).rejects.toThrow(
      'Yalnızca taslak fatura kesilebilir',
    );
    expect(await balance()).toBe(3600);
  });

  it('iade: giden iade alis faturasina baglanir, bakiyeyi arttirir', async () => {
    const purchase = await service.createDraft(input({ direction: 'alis' }));
    await service.issue(organizationId, purchase._id, 'Patron');

    const ret = await service.createDraft(
      input({ type: 'IADE', refInvoiceId: purchase._id }),
    );
    await service.issue(organizationId, ret._id, 'Patron');
    expect(await balance()).toBe(0);
  });

  it('iade: ayni yondeki faturaya baglanamaz', async () => {
    const sale = await service.createDraft(input());
    await service.issue(organizationId, sale._id, 'Patron');
    const ret = await service.createDraft(
      input({ type: 'IADE', refInvoiceId: sale._id }),
    );

    await expect(service.issue(organizationId, ret._id, 'Patron')).rejects.toThrow(
      'İade faturası, aynı carinin kesilmiş karşı yön faturasına bağlanmalı',
    );
  });

  it('iptal: ters kayit, durum iptal', async () => {
    const draft = await service.createDraft(input());
    await service.issue(organizationId, draft._id, 'Patron');
    const cancelled = await service.cancel(organizationId, draft._id, 'Patron');

    expect(cancelled.status).toBe('iptal');
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    expect(await balance()).toBe(0);
  });

  it('tahsilati olan faturayi iptal etmez', async () => {
    const draft = await service.createDraft(input());
    await service.issue(organizationId, draft._id, 'Patron');
    await db
      .collection(INVOICES_COLLECTION)
      .updateOne({ _id: draft._id }, { $set: { paidAmount: 1000 } });

    await expect(service.cancel(organizationId, draft._id, 'Patron')).rejects.toThrow(
      'Bu faturaya bağlı tahsilat/ödeme var. Önce onları iptal edin.',
    );
  });
});
```

- [ ] **Step 2: Kırmızı** — Run: `npx jest src/invoices/invoices.issue.spec.ts` → FAIL (`service.issue is not a function`).

- [ ] **Step 3: Uygulama**

`invoices.service.ts` importlarına ekle: `ConflictException`, `formatMoney`, `TRANSACTION_TYPE_LABELS`, `InvoiceDirection`, `InvoiceType`, `ORGANIZATIONS_COLLECTION` (organizations document dosyasından; dosya adını `grep -rn "ORGANIZATIONS_COLLECTION =" src` ile doğrula), `OrganizationDocument`, `isBillingComplete`, `COUNTERS_COLLECTION`.

Dosya üst kısmına (paymentStatusOf yanına):

```ts
/**
 * Faturanin defterdeki karsiligi. direction belgenin yonudur:
 * giden (satis) IADE = tedarikciye iade -> borcumuz azalir (+, iade_alis);
 * gelen (alis) IADE = musteri iadesi -> alacagimiz azalir (−, iade_satis).
 */
export function ledgerTypeFor(
  direction: InvoiceDirection,
  type: InvoiceType,
): 'fatura' | 'alis_faturasi' | 'iade_satis' | 'iade_alis' {
  if (type === 'IADE') {
    return direction === 'satis' ? 'iade_alis' : 'iade_satis';
  }
  return direction === 'satis' ? 'fatura' : 'alis_faturasi';
}
```

Sınıfa ekle:

```ts
  private organizations() {
    return this.databaseService
      .getCatalogDb()
      .collection<OrganizationDocument>(ORGANIZATIONS_COLLECTION);
  }

  async issue(
    organizationId: ObjectId,
    id: ObjectId,
    actorName: string,
  ): Promise<InvoiceDocument> {
    const draft = await this.findById(organizationId, id);
    if (draft.status !== 'taslak') {
      throw new BadRequestException('Yalnızca taslak fatura kesilebilir');
    }

    const organization = await this.organizations().findOne({
      _id: organizationId,
    });
    if (!isBillingComplete(organization?.billing)) {
      throw new BadRequestException(
        'Fatura kesmek için önce Ayarlar > Fatura bilgileri bölümünü doldurun',
      );
    }
    const series = organization.billing.invoiceSeries;

    const customer = await this.findCustomer(organizationId, draft.customerId);
    if (resolveCurrency(customer.currency) !== draft.currency) {
      throw new BadRequestException(
        `Bu cari ${resolveCurrency(customer.currency)} ile çalışıyor`,
      );
    }
    if (draft.type === 'IADE') {
      await this.assertRefInvoice(draft);
    }

    return this.databaseService.withTransaction(async (session) => {
      const now = new Date();
      const number = await this.nextNumber(
        organizationId,
        series,
        draft.issueDate.getFullYear(),
        session,
      );
      const ledgerType = ledgerTypeFor(draft.direction, draft.type);
      const amount = draft.totals.payable / 100;

      const entry = await this.ledgerService.post({
        organizationId,
        customerId: draft.customerId,
        type: ledgerType,
        amount,
        currency: draft.currency,
        actorName,
        source: 'invoice',
        invoiceId: draft._id,
        workOrderId: draft.workOrderId,
        message: `${TRANSACTION_TYPE_LABELS[ledgerType]}: ${formatMoney(amount, draft.currency)} — ${number}`,
        session,
      });

      const updated = await this.collection().findOneAndUpdate(
        { _id: id, organizationId, status: 'taslak', deletedAt: null },
        {
          $set: {
            status: 'kesildi',
            number,
            party: partyFrom(customer),
            ledgerEntryId: entry.id,
            issuedAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException('Fatura bu sırada değişti, sayfayı yenileyin');
      }
      return updated;
    });
  }

  async cancel(
    organizationId: ObjectId,
    id: ObjectId,
    actorName: string,
  ): Promise<InvoiceDocument> {
    const invoice = await this.findById(organizationId, id);
    if (invoice.status !== 'kesildi') {
      throw new BadRequestException('Yalnızca kesilmiş fatura iptal edilebilir');
    }
    if (invoice.paidAmount > 0) {
      throw new BadRequestException(
        'Bu faturaya bağlı tahsilat/ödeme var. Önce onları iptal edin.',
      );
    }

    return this.databaseService.withTransaction(async (session) => {
      const now = new Date();
      if (invoice.ledgerEntryId) {
        await this.ledgerService.reverse({
          organizationId,
          entryId: invoice.ledgerEntryId,
          actorName,
          source: 'invoice_reversal',
          message: `İptal: ${invoice.number} faturası`,
          session,
        });
      }

      const updated = await this.collection().findOneAndUpdate(
        { _id: id, organizationId, status: 'kesildi', paidAmount: 0 },
        { $set: { status: 'iptal', cancelledAt: now, updatedAt: now } },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException('Fatura bu sırada değişti, sayfayı yenileyin');
      }
      return updated;
    });
  }

  /** SERI + YIL + 9 hane; GIB 16 karakter bicimi. Transaction icinde atomik. */
  private async nextNumber(
    organizationId: ObjectId,
    series: string,
    year: number,
    session: ClientSession,
  ): Promise<string> {
    const counter = await this.databaseService
      .getCatalogDb()
      .collection<{ organizationId: ObjectId; key: string; seq: number }>(
        COUNTERS_COLLECTION,
      )
      .findOneAndUpdate(
        { organizationId, key: `${series}-${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after', session },
      );
    const seq = counter?.seq ?? 1;
    return `${series}${year}${String(seq).padStart(9, '0')}`;
  }

  private async assertRefInvoice(draft: InvoiceDocument): Promise<void> {
    const ref = draft.refInvoiceId
      ? await this.collection().findOne({
          _id: draft.refInvoiceId,
          organizationId: draft.organizationId,
          deletedAt: null,
        })
      : null;
    const valid =
      ref !== null &&
      ref.customerId.equals(draft.customerId) &&
      ref.direction !== draft.direction &&
      ref.type !== 'IADE' &&
      ISSUED_STATUSES.includes(ref.status);
    if (!valid) {
      throw new BadRequestException(
        'İade faturası, aynı carinin kesilmiş karşı yön faturasına bağlanmalı',
      );
    }
  }
```

Controller'a:

```ts
  @Post(':id/issue')
  async issue(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.invoicesService.issue(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.actorName(authUser),
    );
    return this.invoicesService.toResponse(doc);
  }

  @Post(':id/cancel')
  async cancel(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const doc = await this.invoicesService.cancel(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.actorName(authUser),
    );
    return this.invoicesService.toResponse(doc);
  }
```

- [ ] **Step 4: Yeşil** — Run: `npx jest src/invoices` → PASS.

- [ ] **Step 5: Commit**

```bash
npx eslint --fix src/invoices
git add src/invoices
git commit -m "feat(api): fatura kesme (numara + defter) ve iptal (ters kayit)"
```

---

### Task 7: Kasa ve banka hesapları

**Files:**
- Create: `src/cash-accounts/documents/cash-account.document.ts`, `src/cash-accounts/types/cash-account.types.ts`
- Create: `src/cash-accounts/dto/create-cash-account.dto.ts`, `src/cash-accounts/dto/update-cash-account.dto.ts`, `src/cash-accounts/dto/transfer.dto.ts`, `src/cash-accounts/dto/list-movements.dto.ts`
- Create: `src/cash-accounts/cash-accounts.service.ts`, `src/cash-accounts/cash-accounts.controller.ts`, `src/cash-accounts/cash-accounts.module.ts`
- Modify: `src/app.module.ts`, `src/database/database.service.ts`
- Test: `src/cash-accounts/cash-accounts.spec.ts`

**Interfaces:**
- Produces:
  - `CASH_ACCOUNTS_COLLECTION = 'cash_accounts'`, `CASH_MOVEMENTS_COLLECTION = 'cash_movements'`
  - `CashAccountKind = 'kasa' | 'banka' | 'pos'`, `CashMovementType = 'acilis' | 'tahsilat' | 'odeme' | 'virman_giris' | 'virman_cikis' | 'duzeltme'`
  - `CashAccountsService`: `ensureDefault(orgId)`, `list(orgId, includeArchived)`, `findActive(orgId, id, session?)`, `create(input)`, `update(orgId, id, {name, iban})`, `archive(orgId, id)`, `movements(orgId, accountId, filters)`, `postMovement(input: PostMovementInput): Promise<CashMovementDocument>`, `reverseMovement(orgId, movementId, actorName, session): Promise<CashMovementDocument>`, `transfer(input: TransferInput)`, `toResponse(doc)`, `movementToResponse(doc)`

- [ ] **Step 1: Tipler ve doküman**

`src/cash-accounts/documents/cash-account.document.ts`:

```ts
export const CASH_ACCOUNTS_COLLECTION = 'cash_accounts';
export const CASH_MOVEMENTS_COLLECTION = 'cash_movements';
```

`src/cash-accounts/types/cash-account.types.ts`:

```ts
import { ClientSession, ObjectId } from 'mongodb';
import { Currency } from '../../common/customer/customer.constants';
import { PaginationInput } from '../../common/pagination/pagination';

export const CASH_ACCOUNT_KINDS = ['kasa', 'banka', 'pos'] as const;
export type CashAccountKind = (typeof CASH_ACCOUNT_KINDS)[number];

export type CashMovementType =
  | 'acilis'
  | 'tahsilat'
  | 'odeme'
  | 'virman_giris'
  | 'virman_cikis'
  | 'duzeltme';

export interface CashAccountDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  kind: CashAccountKind;
  name: string;
  currency: Currency;
  iban: string | null;
  /** Hareket toplaminin onbellegi (kurus); hareketle ayni transaction'da $inc. */
  balance: number;
  archivedAt: Date | null;
  /** Otomatik acilan kasa. */
  isDefault?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CashMovementDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  accountId: ObjectId;
  at: Date;
  type: CashMovementType;
  /** kurus, isaretli: + giris, − cikis */
  amount: number;
  paymentId: ObjectId | null;
  transferId: string | null;
  note: string | null;
  status: 'posted' | 'reversed';
  reversesMovementId: ObjectId | null;
  actorName: string;
  createdAt: Date;
}

export interface CreateCashAccountInput {
  organizationId: ObjectId;
  kind: CashAccountKind;
  name: string;
  currency: Currency;
  iban: string | null;
  openingBalance: number;
  actorName: string;
}

export interface PostMovementInput {
  organizationId: ObjectId;
  accountId: ObjectId;
  at: Date;
  type: CashMovementType;
  amount: number;
  paymentId?: ObjectId | null;
  transferId?: string | null;
  note?: string | null;
  actorName: string;
  session?: ClientSession;
}

export interface TransferInput {
  organizationId: ObjectId;
  fromAccountId: ObjectId;
  toAccountId: ObjectId;
  amount: number;
  at: Date;
  note: string | null;
  actorName: string;
}

export interface MovementFilters extends PaginationInput {
  from?: Date;
  to?: Date;
}

export interface CashAccountResponse {
  id: string;
  kind: CashAccountKind;
  name: string;
  currency: Currency;
  iban: string | null;
  balance: number;
  archived: boolean;
  createdAt: string;
}

export interface CashMovementResponse {
  id: string;
  accountId: string;
  at: string;
  type: CashMovementType;
  amount: number;
  paymentId: string | null;
  transferId: string | null;
  note: string | null;
  status: 'posted' | 'reversed';
  actorName: string;
}
```

- [ ] **Step 2: DTO'lar**

`create-cash-account.dto.ts`:

```ts
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { CURRENCIES, Currency } from '../../common/customer/customer.constants';
import { CASH_ACCOUNT_KINDS, CashAccountKind } from '../types/cash-account.types';

export class CreateCashAccountDto {
  @IsIn(CASH_ACCOUNT_KINDS, { message: 'Hesap türü kasa, banka veya POS olmalı' })
  kind!: CashAccountKind;

  @IsString()
  @MinLength(2, { message: 'Hesap adı girin' })
  @MaxLength(80)
  name!: string;

  @IsIn(CURRENCIES)
  currency!: Currency;

  @IsOptional()
  @Matches(/^TR\d{24}$/, { message: 'IBAN TR ile başlayan 26 karakter olmalı' })
  iban?: string | null;

  /** kurus */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  openingBalance?: number;
}
```

`update-cash-account.dto.ts`:

```ts
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateCashAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Hesap adı girin' })
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @Matches(/^TR\d{24}$/, { message: 'IBAN TR ile başlayan 26 karakter olmalı' })
  iban?: string | null;
}
```

`transfer.dto.ts`:

```ts
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsMongoId, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class TransferDto {
  @IsMongoId({ message: 'Çıkış hesabı seçin' })
  fromAccountId!: string;

  @IsMongoId({ message: 'Giriş hesabı seçin' })
  toAccountId!: string;

  /** kurus */
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsDateString()
  date!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}
```

`list-movements.dto.ts`:

```ts
import { IsDateString, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';

export class ListMovementsDto extends PaginationQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
```

- [ ] **Step 3: Failing test**

`src/cash-accounts/cash-accounts.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { CashAccountsService } from './cash-accounts.service';
import {
  CASH_ACCOUNTS_COLLECTION,
  CASH_MOVEMENTS_COLLECTION,
} from './documents/cash-account.document';

describe('CashAccountsService', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: CashAccountsService;
  const organizationId = new ObjectId();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    service = new CashAccountsService(fakeDatabase(client, db));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(CASH_ACCOUNTS_COLLECTION).deleteMany({});
    await db.collection(CASH_MOVEMENTS_COLLECTION).deleteMany({});
  });

  const create = (overrides: Partial<Parameters<CashAccountsService['create']>[0]> = {}) =>
    service.create({
      organizationId,
      kind: 'banka',
      name: 'Ziraat TL',
      currency: 'TRY',
      iban: null,
      openingBalance: 0,
      actorName: 'Patron',
      ...overrides,
    });

  it('ilk listede varsayilan TRY kasa acar, ikincide tekrar acmaz', async () => {
    await service.ensureDefault(organizationId);
    await service.ensureDefault(organizationId);
    const accounts = await service.list(organizationId, false);

    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ kind: 'kasa', name: 'Kasa', currency: 'TRY', balance: 0 });
  });

  it('acilis bakiyesini hareketle yazar', async () => {
    const account = await create({ openingBalance: 500000 });
    expect(account.balance).toBe(500000);

    const { docs } = await service.movements(organizationId, account._id, {});
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ type: 'acilis', amount: 500000 });
  });

  it('virman: iki hareket, iki bakiye', async () => {
    const from = await create({ name: 'Kasa', kind: 'kasa', openingBalance: 100000 });
    const to = await create();

    await service.transfer({
      organizationId,
      fromAccountId: from._id,
      toAccountId: to._id,
      amount: 40000,
      at: new Date(),
      note: 'Bankaya yatırıldı',
      actorName: 'Patron',
    });

    const [a, b] = await Promise.all([
      service.findActive(organizationId, from._id),
      service.findActive(organizationId, to._id),
    ]);
    expect(a.balance).toBe(60000);
    expect(b.balance).toBe(40000);
  });

  it('farkli para birimli virmani reddeder', async () => {
    const from = await create();
    const to = await create({ name: 'USD hesap', currency: 'USD' });

    await expect(
      service.transfer({
        organizationId,
        fromAccountId: from._id,
        toAccountId: to._id,
        amount: 100,
        at: new Date(),
        note: null,
        actorName: 'Patron',
      }),
    ).rejects.toThrow('Farklı para birimli hesaplar arasında virman yapılamaz');
  });

  it('bakiyesi olan hesabi arsivlemez, sifirsa arsivler ve listeden dusurur', async () => {
    const account = await create({ openingBalance: 100 });
    await expect(service.archive(organizationId, account._id)).rejects.toThrow(
      'Bakiyesi sıfır olmayan hesap arşivlenemez',
    );

    const empty = await create({ name: 'Boş' });
    await service.archive(organizationId, empty._id);
    const names = (await service.list(organizationId, false)).map((a) => a.name);
    expect(names).not.toContain('Boş');
  });

  it('hareketi ters kayitla geri alir', async () => {
    const account = await create();
    const movement = await service.postMovement({
      organizationId,
      accountId: account._id,
      at: new Date(),
      type: 'tahsilat',
      amount: 2500,
      actorName: 'Patron',
    });

    const database = fakeDatabase(client, db);
    await database.withTransaction((session) =>
      service.reverseMovement(organizationId, movement._id, 'Patron', session),
    );

    expect((await service.findActive(organizationId, account._id)).balance).toBe(0);
    const original = await db
      .collection(CASH_MOVEMENTS_COLLECTION)
      .findOne({ _id: movement._id });
    expect(original?.status).toBe('reversed');
  });
});
```

- [ ] **Step 4: Kırmızı** — Run: `npx jest src/cash-accounts` → FAIL (modül yok).

- [ ] **Step 5: Servis**

`src/cash-accounts/cash-accounts.service.ts`:

```ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import { resolvePagination } from '../common/pagination/pagination';
import { DatabaseService } from '../database/database.service';
import {
  CASH_ACCOUNTS_COLLECTION,
  CASH_MOVEMENTS_COLLECTION,
} from './documents/cash-account.document';
import {
  CashAccountDocument,
  CashAccountResponse,
  CashMovementDocument,
  CashMovementResponse,
  CreateCashAccountInput,
  MovementFilters,
  PostMovementInput,
  TransferInput,
} from './types/cash-account.types';

@Injectable()
export class CashAccountsService {
  constructor(private readonly databaseService: DatabaseService) {}

  private accounts() {
    return this.databaseService
      .getCatalogDb()
      .collection<CashAccountDocument>(CASH_ACCOUNTS_COLLECTION);
  }

  private movementsCollection() {
    return this.databaseService
      .getCatalogDb()
      .collection<CashMovementDocument>(CASH_MOVEMENTS_COLLECTION);
  }

  /**
   * Kullanici hic hesap tanimlamadan tahsilat alabilsin diye. Es zamanli iki
   * ilk istekte (organizationId, isDefault) kismi tekil indexi ikinci kasayi engeller.
   */
  async ensureDefault(organizationId: ObjectId): Promise<void> {
    const exists = await this.accounts().countDocuments(
      { organizationId },
      { limit: 1 },
    );
    if (exists > 0) return;

    const now = new Date();
    await this.accounts().updateOne(
      { organizationId, isDefault: true },
      {
        $setOnInsert: {
          kind: 'kasa',
          name: 'Kasa',
          currency: 'TRY',
          iban: null,
          balance: 0,
          archivedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  async list(organizationId: ObjectId, includeArchived: boolean): Promise<CashAccountDocument[]> {
    return this.accounts()
      .find({ organizationId, ...(includeArchived ? {} : { archivedAt: null }) })
      .sort({ createdAt: 1 })
      .toArray();
  }

  async findActive(
    organizationId: ObjectId,
    id: ObjectId,
    session?: ClientSession,
  ): Promise<CashAccountDocument> {
    const account = await this.accounts().findOne(
      { _id: id, organizationId, archivedAt: null },
      { session },
    );
    if (!account) {
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return account;
  }

  async create(input: CreateCashAccountInput): Promise<CashAccountDocument> {
    return this.databaseService.withTransaction(async (session) => {
      const now = new Date();
      const doc: CashAccountDocument = {
        _id: new ObjectId(),
        organizationId: input.organizationId,
        kind: input.kind,
        name: input.name.trim(),
        currency: input.currency,
        iban: input.iban,
        balance: 0,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.accounts().insertOne(doc, { session });

      if (input.openingBalance > 0) {
        await this.postMovement({
          organizationId: input.organizationId,
          accountId: doc._id,
          at: now,
          type: 'acilis',
          amount: input.openingBalance,
          note: 'Açılış bakiyesi',
          actorName: input.actorName,
          session,
        });
        doc.balance = input.openingBalance;
      }
      return doc;
    });
  }

  async update(
    organizationId: ObjectId,
    id: ObjectId,
    input: { name?: string; iban?: string | null },
  ): Promise<CashAccountDocument> {
    const set: Partial<CashAccountDocument> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name.trim();
    if (input.iban !== undefined) set.iban = input.iban || null;

    const updated = await this.accounts().findOneAndUpdate(
      { _id: id, organizationId, archivedAt: null },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return updated;
  }

  async archive(organizationId: ObjectId, id: ObjectId): Promise<void> {
    const account = await this.findActive(organizationId, id);
    if (account.balance !== 0) {
      throw new BadRequestException('Bakiyesi sıfır olmayan hesap arşivlenemez');
    }
    await this.accounts().updateOne(
      { _id: id, organizationId, balance: 0 },
      { $set: { archivedAt: new Date(), updatedAt: new Date() } },
    );
  }

  async movements(
    organizationId: ObjectId,
    accountId: ObjectId,
    filters: MovementFilters,
  ): Promise<{ docs: CashMovementDocument[]; total: number }> {
    const query: Filter<CashMovementDocument> = { organizationId, accountId };
    if (filters.from || filters.to) {
      query.at = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }
    const { skip, pageSize } = resolvePagination(filters);
    const [docs, total] = await Promise.all([
      this.movementsCollection()
        .find(query)
        .sort({ at: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .toArray(),
      this.movementsCollection().countDocuments(query),
    ]);
    return { docs, total };
  }

  /** Hareket + bakiye. Cagiran transaction veriyorsa onun icinde calisir. */
  async postMovement(input: PostMovementInput): Promise<CashMovementDocument> {
    const session = input.session;
    const doc: CashMovementDocument = {
      _id: new ObjectId(),
      organizationId: input.organizationId,
      accountId: input.accountId,
      at: input.at,
      type: input.type,
      amount: input.amount,
      paymentId: input.paymentId ?? null,
      transferId: input.transferId ?? null,
      note: input.note ?? null,
      status: 'posted',
      reversesMovementId: null,
      actorName: input.actorName,
      createdAt: new Date(),
    };

    await this.movementsCollection().insertOne(doc, { session });
    const updated = await this.accounts().updateOne(
      { _id: input.accountId, organizationId: input.organizationId, archivedAt: null },
      { $inc: { balance: input.amount }, $set: { updatedAt: new Date() } },
      { session },
    );
    if (updated.matchedCount === 0) {
      if (!session) {
        await this.movementsCollection().deleteOne({ _id: doc._id });
      }
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return doc;
  }

  async reverseMovement(
    organizationId: ObjectId,
    movementId: ObjectId,
    actorName: string,
    session: ClientSession,
  ): Promise<CashMovementDocument> {
    const marked = await this.movementsCollection().findOneAndUpdate(
      { _id: movementId, organizationId, status: 'posted' },
      { $set: { status: 'reversed' } },
      { session },
    );
    if (!marked) {
      throw new ConflictException('Kasa hareketi zaten iptal edilmiş');
    }

    const reversal: CashMovementDocument = {
      _id: new ObjectId(),
      organizationId,
      accountId: marked.accountId,
      at: new Date(),
      type: 'duzeltme',
      amount: -marked.amount,
      paymentId: marked.paymentId,
      transferId: marked.transferId,
      note: 'İptal',
      status: 'posted',
      reversesMovementId: marked._id,
      actorName,
      createdAt: new Date(),
    };
    await this.movementsCollection().insertOne(reversal, { session });
    // Arsivlenmis hesapta da bakiye duzelmeli: archivedAt filtresi yok.
    await this.accounts().updateOne(
      { _id: marked.accountId, organizationId },
      { $inc: { balance: reversal.amount }, $set: { updatedAt: new Date() } },
      { session },
    );
    return reversal;
  }

  async transfer(input: TransferInput): Promise<void> {
    if (input.fromAccountId.equals(input.toAccountId)) {
      throw new BadRequestException('Aynı hesaba virman yapılamaz');
    }
    const [from, to] = await Promise.all([
      this.findActive(input.organizationId, input.fromAccountId),
      this.findActive(input.organizationId, input.toAccountId),
    ]);
    if (from.currency !== to.currency) {
      throw new BadRequestException(
        'Farklı para birimli hesaplar arasında virman yapılamaz',
      );
    }

    const transferId = `vr-${randomBytes(4).toString('hex')}`;
    await this.databaseService.withTransaction(async (session) => {
      const base = {
        organizationId: input.organizationId,
        at: input.at,
        transferId,
        note: input.note,
        actorName: input.actorName,
        session,
      };
      await this.postMovement({
        ...base,
        accountId: from._id,
        type: 'virman_cikis',
        amount: -input.amount,
      });
      await this.postMovement({
        ...base,
        accountId: to._id,
        type: 'virman_giris',
        amount: input.amount,
      });
    });
  }

  toResponse(doc: CashAccountDocument): CashAccountResponse {
    return {
      id: doc._id.toHexString(),
      kind: doc.kind,
      name: doc.name,
      currency: doc.currency,
      iban: doc.iban,
      balance: doc.balance,
      archived: doc.archivedAt !== null,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  movementToResponse(doc: CashMovementDocument): CashMovementResponse {
    return {
      id: doc._id.toHexString(),
      accountId: doc.accountId.toHexString(),
      at: doc.at.toISOString(),
      type: doc.type,
      amount: doc.amount,
      paymentId: doc.paymentId?.toHexString() ?? null,
      transferId: doc.transferId,
      note: doc.note,
      status: doc.status,
      actorName: doc.actorName,
    };
  }
}
```

`CashAccountDocument`'e `/** Otomatik acilan kasa. */ isDefault?: boolean;` alanını ekle (Step 1 tiplerine).

- [ ] **Step 6: Controller + modül**

`src/cash-accounts/cash-accounts.controller.ts`:

```ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { UsersService } from '../users/users.service';
import { CashAccountsService } from './cash-accounts.service';
import { CreateCashAccountDto } from './dto/create-cash-account.dto';
import { ListMovementsDto } from './dto/list-movements.dto';
import { TransferDto } from './dto/transfer.dto';
import { UpdateCashAccountDto } from './dto/update-cash-account.dto';

@Controller('cash-accounts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'teklif')
export class CashAccountsController {
  constructor(
    private readonly cashAccountsService: CashAccountsService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(
    @CurrentUser() authUser: AuthenticatedUser,
    @Query('archived') archived?: string,
  ) {
    const organizationId = new ObjectId(authUser.organizationId);
    await this.cashAccountsService.ensureDefault(organizationId);
    const docs = await this.cashAccountsService.list(organizationId, archived === 'true');
    return docs.map((doc) => this.cashAccountsService.toResponse(doc));
  }

  @Post()
  async create(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: CreateCashAccountDto,
  ) {
    const doc = await this.cashAccountsService.create({
      organizationId: new ObjectId(authUser.organizationId),
      kind: dto.kind,
      name: dto.name,
      currency: dto.currency,
      iban: dto.iban || null,
      openingBalance: dto.openingBalance ?? 0,
      actorName: await this.actorName(authUser),
    });
    return this.cashAccountsService.toResponse(doc);
  }

  @Post('transfers')
  @HttpCode(HttpStatus.NO_CONTENT)
  async transfer(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: TransferDto,
  ): Promise<void> {
    await this.cashAccountsService.transfer({
      organizationId: new ObjectId(authUser.organizationId),
      fromAccountId: new ObjectId(dto.fromAccountId),
      toAccountId: new ObjectId(dto.toAccountId),
      amount: dto.amount,
      at: new Date(dto.date),
      note: dto.note?.trim() || null,
      actorName: await this.actorName(authUser),
    });
  }

  @Patch(':id')
  async update(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCashAccountDto,
  ) {
    const doc = await this.cashAccountsService.update(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      { name: dto.name, iban: dto.iban },
    );
    return this.cashAccountsService.toResponse(doc);
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  async archive(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.cashAccountsService.archive(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
    );
  }

  @Get(':id/movements')
  async movements(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Query() query: ListMovementsDto,
  ) {
    const { docs, total } = await this.cashAccountsService.movements(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      {
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        page: query.page,
        pageSize: query.pageSize,
      },
    );
    return paginate(
      docs.map((doc) => this.cashAccountsService.movementToResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  private async actorName(authUser: AuthenticatedUser): Promise<string> {
    return (await this.usersService.findById(new ObjectId(authUser.userId))).name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Kasa/banka hesabı bulunamadı');
    }
    return new ObjectId(id);
  }
}
```

`src/cash-accounts/cash-accounts.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { CashAccountsController } from './cash-accounts.controller';
import { CashAccountsService } from './cash-accounts.service';

@Module({
  imports: [UsersModule],
  controllers: [CashAccountsController],
  providers: [CashAccountsService],
  exports: [CashAccountsService],
})
export class CashAccountsModule {}
```

`app.module.ts`'e `CashAccountsModule` ekle. `ensureIndexes()` sonuna:

```ts
    await this.catalogDb
      .collection('cash_accounts')
      .createIndex({ organizationId: 1, archivedAt: 1 });
    await this.catalogDb
      .collection('cash_accounts')
      .createIndex(
        { organizationId: 1, isDefault: 1 },
        { unique: true, partialFilterExpression: { isDefault: true } },
      );
    await this.catalogDb
      .collection('cash_movements')
      .createIndex({ organizationId: 1, accountId: 1, at: -1 });
```

- [ ] **Step 7: Yeşil + commit**

Run: `npx jest src/cash-accounts` → PASS.

```bash
npx eslint --fix src/cash-accounts src/app.module.ts src/database/database.service.ts
git add src/cash-accounts src/app.module.ts src/database/database.service.ts
git commit -m "feat(api): kasa/banka/POS hesaplari, hareketler ve virman"
```

---

### Task 8: Tahsilat ve ödeme

**Files:**
- Create: `src/payments/documents/payment.document.ts`, `src/payments/types/payment.types.ts`
- Create: `src/payments/dto/create-payment.dto.ts`, `src/payments/dto/allocate-payment.dto.ts`, `src/payments/dto/list-payments.dto.ts`, `src/payments/dto/open-invoices.dto.ts`
- Create: `src/payments/payments.service.ts`, `src/payments/allocation.ts`, `src/payments/payments.controller.ts`, `src/payments/payments.module.ts`
- Modify: `src/app.module.ts`, `src/database/database.service.ts`
- Test: `src/payments/allocation.spec.ts`, `src/payments/payments.spec.ts`

**Interfaces:**
- Consumes: `CashAccountsService.findActive/postMovement/reverseMovement` (Task 7), `LedgerService.post/reverse` (Task 1), `INVOICES_COLLECTION`, `InvoiceDocument`, `ISSUED_STATUSES`, `ledgerTypeFor` (Task 5-6).
- Produces:
  - `PAYMENTS_COLLECTION = 'payments'`
  - `autoAllocate(amount: number, open: OpenInvoice[]): Allocation[]` (saf)
  - `PaymentsService`: `create(input: CreatePaymentInput)`, `allocate(orgId, paymentId, allocations: AllocationInput[])`, `cancel(orgId, paymentId, actorName)`, `openInvoices(orgId, customerId, direction: PaymentDirection)`, `list(orgId, filters)`, `toResponse(doc)`
  - Uçlar: `GET/POST /payments`, `POST /payments/:id/allocate`, `POST /payments/:id/cancel`, `GET /payments/open-invoices?customerId&direction`

- [ ] **Step 1: Dağıtım algoritması — failing test**

`src/payments/allocation.spec.ts`:

```ts
import { autoAllocate, OpenInvoice } from './allocation';

const inv = (id: string, remaining: number, due: string | null, issue: string): OpenInvoice => ({
  invoiceId: id,
  remaining,
  dueDate: due ? new Date(due) : null,
  issueDate: new Date(issue),
});

describe('autoAllocate', () => {
  it('en eski vadeden baslar, kismi kapatir', () => {
    const result = autoAllocate(15000, [
      inv('b', 10000, '2026-11-01', '2026-10-01'),
      inv('a', 10000, '2026-10-15', '2026-09-15'),
    ]);
    expect(result).toEqual([
      { invoiceId: 'a', amount: 10000 },
      { invoiceId: 'b', amount: 5000 },
    ]);
  });

  it('vadesizler vadelilerden sonra, kendi aralarinda fatura tarihine gore', () => {
    const result = autoAllocate(30000, [
      inv('nodue-new', 10000, null, '2026-09-20'),
      inv('nodue-old', 10000, null, '2026-09-01'),
      inv('due', 10000, '2026-12-01', '2026-10-01'),
    ]);
    expect(result.map((r) => r.invoiceId)).toEqual(['due', 'nodue-old', 'nodue-new']);
  });

  it('artan tutar dagitilmaz (avans)', () => {
    expect(autoAllocate(25000, [inv('a', 10000, null, '2026-09-01')])).toEqual([
      { invoiceId: 'a', amount: 10000 },
    ]);
  });
});
```

- [ ] **Step 2: Kırmızı** — Run: `npx jest src/payments/allocation.spec.ts` → FAIL.

- [ ] **Step 3: `allocation.ts`**

```ts
export interface OpenInvoice {
  invoiceId: string;
  remaining: number;
  dueDate: Date | null;
  issueDate: Date;
}

export interface Allocation {
  invoiceId: string;
  amount: number;
}

/**
 * Kullanici fatura secmediyse: vadesi en yakin/gecmis olandan baslayarak
 * kapatir; vadesiz faturalar sonra, fatura tarihine gore. Artan tutar avans.
 */
export function autoAllocate(amount: number, open: OpenInvoice[]): Allocation[] {
  const ordered = [...open].sort((a, b) => {
    if (a.dueDate && b.dueDate) return a.dueDate.getTime() - b.dueDate.getTime();
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return a.issueDate.getTime() - b.issueDate.getTime();
  });

  const result: Allocation[] = [];
  let left = amount;
  for (const invoice of ordered) {
    if (left <= 0) break;
    const share = Math.min(left, invoice.remaining);
    if (share > 0) {
      result.push({ invoiceId: invoice.invoiceId, amount: share });
      left -= share;
    }
  }
  return result;
}
```

Run: `npx jest src/payments/allocation.spec.ts` → PASS.

- [ ] **Step 4: Tipler, doküman, DTO'lar**

`src/payments/documents/payment.document.ts`: `export const PAYMENTS_COLLECTION = 'payments';`

`src/payments/types/payment.types.ts`:

```ts
import { ObjectId } from 'mongodb';
import { Currency } from '../../common/customer/customer.constants';
import { PaginationInput } from '../../common/pagination/pagination';

export const PAYMENT_DIRECTIONS = ['tahsilat', 'odeme'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

export const PAYMENT_METHODS = ['nakit', 'havale', 'kart', 'diger'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface PaymentAllocationDocument {
  invoiceId: ObjectId;
  amount: number;
}

export interface PaymentDocument {
  _id: ObjectId;
  organizationId: ObjectId;
  direction: PaymentDirection;
  customerId: ObjectId;
  /** Listede cari adi icin; olusturma anindaki ad. */
  customerName: string;
  accountId: ObjectId;
  method: PaymentMethod;
  /** kurus */
  amount: number;
  currency: Currency;
  date: Date;
  allocations: PaymentAllocationDocument[];
  note: string | null;
  status: 'posted' | 'reversed';
  ledgerEntryId: string;
  cashMovementId: ObjectId;
  actorName: string;
  reversedAt: Date | null;
  createdAt: Date;
}

export interface AllocationInput {
  invoiceId: ObjectId;
  amount: number;
}

export interface CreatePaymentInput {
  organizationId: ObjectId;
  direction: PaymentDirection;
  customerId: ObjectId;
  accountId: ObjectId;
  method: PaymentMethod;
  amount: number;
  date: Date;
  /** null: otomatik dagit; []: hic dagitma (avans) */
  allocations: AllocationInput[] | null;
  note: string | null;
  actorName: string;
}

export interface PaymentListFilters extends PaginationInput {
  customerId?: ObjectId;
  accountId?: ObjectId;
  direction?: PaymentDirection;
  from?: Date;
  to?: Date;
}

export interface PaymentResponse {
  id: string;
  direction: PaymentDirection;
  customerId: string;
  customerName: string;
  accountId: string;
  method: PaymentMethod;
  amount: number;
  unallocated: number;
  currency: Currency;
  date: string;
  allocations: { invoiceId: string; amount: number }[];
  note: string | null;
  status: 'posted' | 'reversed';
  actorName: string;
  createdAt: string;
}

export interface OpenInvoiceResponse {
  id: string;
  number: string | null;
  issueDate: string;
  dueDate: string | null;
  payable: number;
  remaining: number;
  overdue: boolean;
}
```

`src/payments/dto/create-payment.dto.ts`:

```ts
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  PAYMENT_DIRECTIONS,
  PAYMENT_METHODS,
  PaymentDirection,
  PaymentMethod,
} from '../types/payment.types';

export class AllocationDto {
  @IsMongoId()
  invoiceId!: string;

  /** kurus */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount!: number;
}

export class CreatePaymentDto {
  @IsIn(PAYMENT_DIRECTIONS)
  direction!: PaymentDirection;

  @IsMongoId({ message: 'Cari seçin' })
  customerId!: string;

  @IsMongoId({ message: 'Kasa/banka hesabı seçin' })
  accountId!: string;

  @IsIn(PAYMENT_METHODS, { message: 'Geçersiz ödeme şekli' })
  method!: PaymentMethod;

  /** kurus */
  @Type(() => Number)
  @IsInt({ message: 'Tutar kuruş cinsinden tam sayı olmalı' })
  @Min(1, { message: 'Tutar 0’dan büyük olmalı' })
  amount!: number;

  @IsDateString()
  date!: string;

  /** Gonderilmezse otomatik dagitilir. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[] | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
```

`allocate-payment.dto.ts`:

```ts
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { AllocationDto } from './create-payment.dto';

export class AllocatePaymentDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations!: AllocationDto[];
}
```

`list-payments.dto.ts`:

```ts
import { IsDateString, IsIn, IsMongoId, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import { PAYMENT_DIRECTIONS, PaymentDirection } from '../types/payment.types';

export class ListPaymentsDto extends PaginationQueryDto {
  @IsOptional() @IsMongoId() customerId?: string;
  @IsOptional() @IsMongoId() accountId?: string;
  @IsOptional() @IsIn(PAYMENT_DIRECTIONS) direction?: PaymentDirection;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
```

`open-invoices.dto.ts`:

```ts
import { IsIn, IsMongoId } from 'class-validator';
import { PAYMENT_DIRECTIONS, PaymentDirection } from '../types/payment.types';

export class OpenInvoicesDto {
  @IsMongoId()
  customerId!: string;

  @IsIn(PAYMENT_DIRECTIONS)
  direction!: PaymentDirection;
}
```

- [ ] **Step 5: Servis testi (failing)**

`src/payments/payments.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { CashAccountsService } from '../cash-accounts/cash-accounts.service';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { INVOICES_COLLECTION } from '../invoices/documents/invoice.document';
import { LEDGER_ENTRIES_COLLECTION } from '../ledger/documents/ledger-entry.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: PaymentsService;
  let cash: CashAccountsService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();
  let accountId: ObjectId;

  const insertInvoice = async (
    payable: number,
    due: string | null,
    overrides: Record<string, unknown> = {},
  ): Promise<ObjectId> => {
    const _id = new ObjectId();
    await db.collection(INVOICES_COLLECTION).insertOne({
      _id,
      organizationId,
      customerId,
      direction: 'satis',
      type: 'SATIS',
      status: 'kesildi',
      number: `UST2026${_id.toHexString().slice(-9)}`,
      issueDate: new Date('2026-09-01'),
      dueDate: due ? new Date(due) : null,
      currency: 'TRY',
      totals: { payable },
      paidAmount: 0,
      deletedAt: null,
      ...overrides,
    });
    return _id;
  };

  const paid = async (id: ObjectId) =>
    (await db.collection(INVOICES_COLLECTION).findOne({ _id: id }))?.paidAmount;
  const balance = async () =>
    (await db.collection(CUSTOMERS_COLLECTION).findOne({ _id: customerId }))?.balance;

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    await db
      .collection(LEDGER_ENTRIES_COLLECTION)
      .createIndex({ organizationId: 1, id: 1 }, { unique: true });
    const database = fakeDatabase(client, db);
    cash = new CashAccountsService(database);
    service = new PaymentsService(database, new LedgerService(database), cash);
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    for (const name of [
      INVOICES_COLLECTION,
      CUSTOMERS_COLLECTION,
      LEDGER_ENTRIES_COLLECTION,
      'payments',
      'cash_accounts',
      'cash_movements',
    ]) {
      await db.collection(name).deleteMany({});
    }
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Yapı A.Ş.',
      type: 'musteri',
      currency: 'TRY',
      balance: 300,
      deletedAt: null,
    });
    accountId = (
      await cash.create({
        organizationId,
        kind: 'kasa',
        name: 'Kasa',
        currency: 'TRY',
        iban: null,
        openingBalance: 0,
        actorName: 'Patron',
      })
    )._id;
  });

  const base = {
    direction: 'tahsilat' as const,
    method: 'nakit' as const,
    date: new Date('2026-10-01'),
    note: null,
    actorName: 'Patron',
  };

  it('otomatik dagitir: defter, kasa, faturalar tek seferde', async () => {
    const older = await insertInvoice(10000, '2026-09-15');
    const newer = await insertInvoice(20000, '2026-10-15');

    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 15000,
      allocations: null,
    });

    expect(payment.allocations.map((a) => a.amount)).toEqual([10000, 5000]);
    expect(service.toResponse(payment).customerName).toBe('Yapı A.Ş.');
    expect(await paid(older)).toBe(10000);
    expect(await paid(newer)).toBe(5000);
    expect(await balance()).toBe(150);
    expect((await cash.findActive(organizationId, accountId)).balance).toBe(15000);
  });

  it('acik fatura yoksa avans olarak kalir', async () => {
    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 5000,
      allocations: null,
    });
    expect(payment.allocations).toEqual([]);
    expect(service.toResponse(payment).unallocated).toBe(5000);
  });

  it('elle dagitimda fatura kalanini asamaz', async () => {
    const invoice = await insertInvoice(10000, null);
    await expect(
      service.create({
        ...base,
        organizationId,
        customerId,
        accountId,
        amount: 20000,
        allocations: [{ invoiceId: invoice, amount: 15000 }],
      }),
    ).rejects.toThrow('Dağıtım faturanın kalan tutarını aşıyor');
    expect(await paid(invoice)).toBe(0);
    expect(await balance()).toBe(300);
  });

  it('tahsilat yalnizca satis faturalarina baglanir', async () => {
    const purchase = await insertInvoice(10000, null, { direction: 'alis' });
    await expect(
      service.create({
        ...base,
        organizationId,
        customerId,
        accountId,
        amount: 10000,
        allocations: [{ invoiceId: purchase, amount: 10000 }],
      }),
    ).rejects.toThrow('Bu fatura bu işleme bağlanamaz');
  });

  it('hesap ve cari para birimi uyusmali', async () => {
    const usd = await cash.create({
      organizationId,
      kind: 'banka',
      name: 'USD',
      currency: 'USD',
      iban: null,
      openingBalance: 0,
      actorName: 'Patron',
    });
    await expect(
      service.create({
        ...base,
        organizationId,
        customerId,
        accountId: usd._id,
        amount: 100,
        allocations: null,
      }),
    ).rejects.toThrow('Hesabın para birimi (USD) carinin para birimiyle (TRY) aynı olmalı');
  });

  it('avansi sonradan faturaya baglar', async () => {
    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 8000,
      allocations: [],
    });
    const invoice = await insertInvoice(10000, null);

    const updated = await service.allocate(organizationId, payment._id, [
      { invoiceId: invoice, amount: 8000 },
    ]);
    expect(updated.allocations).toHaveLength(1);
    expect(await paid(invoice)).toBe(8000);

    await expect(
      service.allocate(organizationId, payment._id, [{ invoiceId: invoice, amount: 1 }]),
    ).rejects.toThrow('Dağıtım ödemenin boşta kalan tutarını aşıyor');
  });

  it('iptal: defter, kasa, fatura geri doner', async () => {
    const invoice = await insertInvoice(10000, null);
    const payment = await service.create({
      ...base,
      organizationId,
      customerId,
      accountId,
      amount: 10000,
      allocations: null,
    });

    const cancelled = await service.cancel(organizationId, payment._id, 'Patron');
    expect(cancelled.status).toBe('reversed');
    expect(cancelled.allocations).toEqual([]);
    expect(await paid(invoice)).toBe(0);
    expect(await balance()).toBe(300);
    expect((await cash.findActive(organizationId, accountId)).balance).toBe(0);
  });

  it('odeme: tedarikci alis faturasina, kasadan cikis', async () => {
    const purchase = await insertInvoice(4000, null, { direction: 'alis' });
    const payment = await service.create({
      ...base,
      direction: 'odeme',
      organizationId,
      customerId,
      accountId,
      amount: 4000,
      allocations: null,
    });

    expect(payment.allocations[0].invoiceId).toEqual(purchase);
    expect((await cash.findActive(organizationId, accountId)).balance).toBe(-4000);
    expect(await balance()).toBe(340);
  });

  it('acik faturalar: yalniz kalan > 0 ve kesilmis olanlar', async () => {
    await insertInvoice(10000, null);
    await insertInvoice(10000, null, { paidAmount: 10000 });
    await insertInvoice(10000, null, { status: 'taslak' });
    await insertInvoice(10000, null, { status: 'iptal' });

    const open = await service.openInvoices(organizationId, customerId, 'tahsilat');
    expect(open).toHaveLength(1);
    expect(open[0].remaining).toBe(10000);
  });
});
```

- [ ] **Step 6: Kırmızı** — Run: `npx jest src/payments/payments.spec.ts` → FAIL.

- [ ] **Step 7: Servis**

`src/payments/payments.service.ts`:

```ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientSession, Filter, ObjectId } from 'mongodb';
import { CashAccountsService } from '../cash-accounts/cash-accounts.service';
import {
  formatMoney,
  resolveCurrency,
  TRANSACTION_TYPE_LABELS,
} from '../common/customer/customer.constants';
import { ISSUED_STATUSES } from '../common/invoice/invoice.constants';
import { resolvePagination } from '../common/pagination/pagination';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { CustomerDocument } from '../customers/types/customer.types';
import { DatabaseService } from '../database/database.service';
import { INVOICES_COLLECTION } from '../invoices/documents/invoice.document';
import { InvoiceDocument } from '../invoices/types/invoice.types';
import { LedgerService } from '../ledger/ledger.service';
import { autoAllocate } from './allocation';
import { PAYMENTS_COLLECTION } from './documents/payment.document';
import {
  AllocationInput,
  CreatePaymentInput,
  OpenInvoiceResponse,
  PaymentAllocationDocument,
  PaymentDirection,
  PaymentDocument,
  PaymentListFilters,
  PaymentResponse,
} from './types/payment.types';

/**
 * Tahsilat yalniz bize borc doguran faturalara (giden satis), odeme yalniz
 * bizim borclandigimiz faturalara (gelen alis) baglanir. IADE baglanmaz.
 */
function eligibleFilter(direction: PaymentDirection): Filter<InvoiceDocument> {
  return {
    direction: direction === 'tahsilat' ? 'satis' : 'alis',
    type: { $ne: 'IADE' },
    status: { $in: [...ISSUED_STATUSES] },
    deletedAt: null,
  };
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly ledgerService: LedgerService,
    private readonly cashAccountsService: CashAccountsService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<PaymentDocument>(PAYMENTS_COLLECTION);
  }

  private invoices() {
    return this.databaseService
      .getCatalogDb()
      .collection<InvoiceDocument>(INVOICES_COLLECTION);
  }

  private async findCustomer(organizationId: ObjectId, id: ObjectId): Promise<CustomerDocument> {
    const customer = await this.databaseService
      .getCatalogDb()
      .collection<CustomerDocument>(CUSTOMERS_COLLECTION)
      .findOne({ _id: id, organizationId, deletedAt: null });
    if (!customer) {
      throw new NotFoundException('Cari hesap bulunamadı');
    }
    return customer;
  }

  async findById(organizationId: ObjectId, id: ObjectId): Promise<PaymentDocument> {
    const doc = await this.collection().findOne({ _id: id, organizationId });
    if (!doc) {
      throw new NotFoundException('Tahsilat/ödeme bulunamadı');
    }
    return doc;
  }

  async openInvoices(
    organizationId: ObjectId,
    customerId: ObjectId,
    direction: PaymentDirection,
  ): Promise<OpenInvoiceResponse[]> {
    const docs = await this.invoices()
      .find({
        organizationId,
        customerId,
        ...eligibleFilter(direction),
        $expr: { $lt: ['$paidAmount', '$totals.payable'] },
      })
      .sort({ dueDate: 1, issueDate: 1 })
      .toArray();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return docs.map((doc) => ({
      id: doc._id.toHexString(),
      number: doc.number,
      issueDate: doc.issueDate.toISOString(),
      dueDate: doc.dueDate?.toISOString() ?? null,
      payable: doc.totals.payable,
      remaining: doc.totals.payable - doc.paidAmount,
      overdue: doc.dueDate !== null && doc.dueDate < today,
    }));
  }

  async create(input: CreatePaymentInput): Promise<PaymentDocument> {
    const customer = await this.findCustomer(input.organizationId, input.customerId);
    const account = await this.cashAccountsService.findActive(
      input.organizationId,
      input.accountId,
    );
    const currency = resolveCurrency(customer.currency);
    if (account.currency !== currency) {
      throw new BadRequestException(
        `Hesabın para birimi (${account.currency}) carinin para birimiyle (${currency}) aynı olmalı`,
      );
    }

    const allocations =
      input.allocations ??
      autoAllocate(
        input.amount,
        (await this.openInvoices(input.organizationId, input.customerId, input.direction)).map(
          (open) => ({
            invoiceId: open.id,
            remaining: open.remaining,
            dueDate: open.dueDate ? new Date(open.dueDate) : null,
            issueDate: new Date(open.issueDate),
          }),
        ),
      ).map((a) => ({ invoiceId: new ObjectId(a.invoiceId), amount: a.amount }));

    this.assertTotal(allocations, input.amount, 'Dağıtım toplamı ödeme tutarını aşamaz');

    return this.databaseService.withTransaction(async (session) => {
      const paymentId = new ObjectId();
      const amountTl = input.amount / 100;
      const entry = await this.ledgerService.post({
        organizationId: input.organizationId,
        customerId: input.customerId,
        type: input.direction,
        amount: amountTl,
        currency,
        actorName: input.actorName,
        source: 'payment',
        paymentId,
        message: `${TRANSACTION_TYPE_LABELS[input.direction]}: ${formatMoney(amountTl, currency)} — ${account.name}${
          input.note ? ` — ${input.note}` : ''
        }`,
        session,
      });

      const movement = await this.cashAccountsService.postMovement({
        organizationId: input.organizationId,
        accountId: account._id,
        at: input.date,
        type: input.direction,
        amount: input.direction === 'tahsilat' ? input.amount : -input.amount,
        paymentId,
        note: `${customer.name}${input.note ? ` — ${input.note}` : ''}`,
        actorName: input.actorName,
        session,
      });

      await this.applyAllocations(
        input.organizationId,
        input.customerId,
        input.direction,
        allocations,
        session,
      );

      const doc: PaymentDocument = {
        _id: paymentId,
        organizationId: input.organizationId,
        direction: input.direction,
        customerId: input.customerId,
        customerName: customer.name,
        accountId: account._id,
        method: input.method,
        amount: input.amount,
        currency,
        date: input.date,
        allocations,
        note: input.note?.trim() || null,
        status: 'posted',
        ledgerEntryId: entry.id,
        cashMovementId: movement._id,
        actorName: input.actorName,
        reversedAt: null,
        createdAt: new Date(),
      };
      await this.collection().insertOne(doc, { session });
      return doc;
    });
  }

  async allocate(
    organizationId: ObjectId,
    paymentId: ObjectId,
    allocations: AllocationInput[],
  ): Promise<PaymentDocument> {
    const payment = await this.findById(organizationId, paymentId);
    if (payment.status !== 'posted') {
      throw new BadRequestException('İptal edilmiş işlem dağıtılamaz');
    }
    const unallocated = payment.amount - this.sum(payment.allocations);
    this.assertTotal(allocations, unallocated, 'Dağıtım ödemenin boşta kalan tutarını aşıyor');

    return this.databaseService.withTransaction(async (session) => {
      await this.applyAllocations(
        organizationId,
        payment.customerId,
        payment.direction,
        allocations,
        session,
      );
      const merged = this.merge(payment.allocations, allocations);
      const updated = await this.collection().findOneAndUpdate(
        { _id: paymentId, organizationId, status: 'posted', allocations: payment.allocations },
        { $set: { allocations: merged } },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException('İşlem bu sırada değişti, sayfayı yenileyin');
      }
      return updated;
    });
  }

  async cancel(
    organizationId: ObjectId,
    paymentId: ObjectId,
    actorName: string,
  ): Promise<PaymentDocument> {
    const payment = await this.findById(organizationId, paymentId);
    if (payment.status !== 'posted') {
      throw new BadRequestException('Bu işlem zaten iptal edilmiş');
    }

    return this.databaseService.withTransaction(async (session) => {
      await this.ledgerService.reverse({
        organizationId,
        entryId: payment.ledgerEntryId,
        actorName,
        source: 'payment_reversal',
        message: `İptal: ${TRANSACTION_TYPE_LABELS[payment.direction]} ${formatMoney(payment.amount / 100, payment.currency)}`,
        session,
      });
      await this.cashAccountsService.reverseMovement(
        organizationId,
        payment.cashMovementId,
        actorName,
        session,
      );
      for (const allocation of payment.allocations) {
        await this.invoices().updateOne(
          { _id: allocation.invoiceId, organizationId },
          { $inc: { paidAmount: -allocation.amount }, $set: { updatedAt: new Date() } },
          { session },
        );
      }
      const updated = await this.collection().findOneAndUpdate(
        { _id: paymentId, organizationId, status: 'posted' },
        { $set: { status: 'reversed', allocations: [], reversedAt: new Date() } },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        throw new ConflictException('İşlem bu sırada değişti, sayfayı yenileyin');
      }
      return updated;
    });
  }

  async list(
    organizationId: ObjectId,
    filters: PaymentListFilters,
  ): Promise<{ docs: PaymentDocument[]; total: number }> {
    const query: Filter<PaymentDocument> = { organizationId };
    if (filters.customerId) query.customerId = filters.customerId;
    if (filters.accountId) query.accountId = filters.accountId;
    if (filters.direction) query.direction = filters.direction;
    if (filters.from || filters.to) {
      query.date = {
        ...(filters.from ? { $gte: filters.from } : {}),
        ...(filters.to ? { $lte: filters.to } : {}),
      };
    }
    const { skip, pageSize } = resolvePagination(filters);
    const [docs, total] = await Promise.all([
      this.collection().find(query).sort({ date: -1, createdAt: -1 }).skip(skip).limit(pageSize).toArray(),
      this.collection().countDocuments(query),
    ]);
    return { docs, total };
  }

  toResponse(doc: PaymentDocument): PaymentResponse {
    return {
      id: doc._id.toHexString(),
      direction: doc.direction,
      customerId: doc.customerId.toHexString(),
      customerName: doc.customerName,
      accountId: doc.accountId.toHexString(),
      method: doc.method,
      amount: doc.amount,
      unallocated: doc.status === 'posted' ? doc.amount - this.sum(doc.allocations) : 0,
      currency: doc.currency,
      date: doc.date.toISOString(),
      allocations: doc.allocations.map((a) => ({
        invoiceId: a.invoiceId.toHexString(),
        amount: a.amount,
      })),
      note: doc.note,
      status: doc.status,
      actorName: doc.actorName,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  /**
   * Her dagitim icin faturanin kalanini atomik kontrol edip paidAmount'u arttirir.
   * Eslesme yoksa (uygun degil ya da kalan asildi) transaction geri alinir.
   */
  private async applyAllocations(
    organizationId: ObjectId,
    customerId: ObjectId,
    direction: PaymentDirection,
    allocations: AllocationInput[],
    session: ClientSession,
  ): Promise<void> {
    for (const allocation of allocations) {
      const invoice = await this.invoices().findOne(
        { _id: allocation.invoiceId, organizationId, customerId, ...eligibleFilter(direction) },
        { session },
      );
      if (!invoice) {
        throw new BadRequestException('Bu fatura bu işleme bağlanamaz');
      }
      const result = await this.invoices().updateOne(
        {
          _id: allocation.invoiceId,
          organizationId,
          $expr: {
            $lte: [{ $add: ['$paidAmount', allocation.amount] }, '$totals.payable'],
          },
        },
        { $inc: { paidAmount: allocation.amount }, $set: { updatedAt: new Date() } },
        { session },
      );
      if (result.modifiedCount === 0) {
        throw new BadRequestException('Dağıtım faturanın kalan tutarını aşıyor');
      }
    }
  }

  private assertTotal(allocations: AllocationInput[], limit: number, message: string): void {
    const ids = allocations.map((a) => a.invoiceId.toHexString());
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Aynı fatura iki kez seçilmiş');
    }
    if (this.sum(allocations) > limit) {
      throw new BadRequestException(message);
    }
  }

  private sum(allocations: { amount: number }[]): number {
    return allocations.reduce((total, a) => total + a.amount, 0);
  }

  private merge(
    current: PaymentAllocationDocument[],
    added: AllocationInput[],
  ): PaymentAllocationDocument[] {
    const result = current.map((a) => ({ ...a }));
    for (const allocation of added) {
      const existing = result.find((a) => a.invoiceId.equals(allocation.invoiceId));
      if (existing) existing.amount += allocation.amount;
      else result.push({ invoiceId: allocation.invoiceId, amount: allocation.amount });
    }
    return result;
  }
}
```

- [ ] **Step 8: Controller + modül**

`src/payments/payments.controller.ts`:

```ts
import { Body, Controller, Get, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { paginate, resolvePagination } from '../common/pagination/pagination';
import { UsersService } from '../users/users.service';
import { AllocatePaymentDto } from './dto/allocate-payment.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ListPaymentsDto } from './dto/list-payments.dto';
import { OpenInvoicesDto } from './dto/open-invoices.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner', 'teklif')
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  async list(@CurrentUser() authUser: AuthenticatedUser, @Query() query: ListPaymentsDto) {
    const { docs, total } = await this.paymentsService.list(
      new ObjectId(authUser.organizationId),
      {
        customerId: query.customerId ? new ObjectId(query.customerId) : undefined,
        accountId: query.accountId ? new ObjectId(query.accountId) : undefined,
        direction: query.direction,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        page: query.page,
        pageSize: query.pageSize,
      },
    );
    return paginate(
      docs.map((doc) => this.paymentsService.toResponse(doc)),
      total,
      resolvePagination(query),
    );
  }

  /** ':id' rotasindan once tanimli olmali. */
  @Get('open-invoices')
  async openInvoices(@CurrentUser() authUser: AuthenticatedUser, @Query() query: OpenInvoicesDto) {
    return this.paymentsService.openInvoices(
      new ObjectId(authUser.organizationId),
      new ObjectId(query.customerId),
      query.direction,
    );
  }

  @Post()
  async create(@CurrentUser() authUser: AuthenticatedUser, @Body() dto: CreatePaymentDto) {
    const doc = await this.paymentsService.create({
      organizationId: new ObjectId(authUser.organizationId),
      direction: dto.direction,
      customerId: new ObjectId(dto.customerId),
      accountId: new ObjectId(dto.accountId),
      method: dto.method,
      amount: dto.amount,
      date: new Date(dto.date),
      allocations:
        dto.allocations === undefined || dto.allocations === null
          ? null
          : dto.allocations.map((a) => ({ invoiceId: new ObjectId(a.invoiceId), amount: a.amount })),
      note: dto.note ?? null,
      actorName: await this.actorName(authUser),
    });
    return this.paymentsService.toResponse(doc);
  }

  @Post(':id/allocate')
  async allocate(
    @CurrentUser() authUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AllocatePaymentDto,
  ) {
    const doc = await this.paymentsService.allocate(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      dto.allocations.map((a) => ({ invoiceId: new ObjectId(a.invoiceId), amount: a.amount })),
    );
    return this.paymentsService.toResponse(doc);
  }

  @Post(':id/cancel')
  async cancel(@CurrentUser() authUser: AuthenticatedUser, @Param('id') id: string) {
    const doc = await this.paymentsService.cancel(
      new ObjectId(authUser.organizationId),
      this.toObjectId(id),
      await this.actorName(authUser),
    );
    return this.paymentsService.toResponse(doc);
  }

  private async actorName(authUser: AuthenticatedUser): Promise<string> {
    return (await this.usersService.findById(new ObjectId(authUser.userId))).name;
  }

  private toObjectId(id: string): ObjectId {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Tahsilat/ödeme bulunamadı');
    }
    return new ObjectId(id);
  }
}
```

`src/payments/payments.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { CashAccountsModule } from '../cash-accounts/cash-accounts.module';
import { LedgerModule } from '../ledger/ledger.module';
import { UsersModule } from '../users/users.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [UsersModule, LedgerModule, CashAccountsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
})
export class PaymentsModule {}
```

`app.module.ts`'e `PaymentsModule`. `ensureIndexes()` sonuna:

```ts
    await this.catalogDb
      .collection('payments')
      .createIndex({ organizationId: 1, date: -1 });
    await this.catalogDb
      .collection('payments')
      .createIndex({ organizationId: 1, customerId: 1, date: -1 });
```

- [ ] **Step 9: Yeşil + commit**

Run: `npx jest src/payments src/cash-accounts src/invoices` → PASS.

```bash
npx eslint --fix src/payments src/app.module.ts src/database/database.service.ts
git add src/payments src/app.module.ts src/database/database.service.ts
git commit -m "feat(api): faturaya baglanan tahsilat/odeme, otomatik dagitim ve iptal"
```

---

### Task 9: Teklif onayı → taslak fatura

**Files:**
- Modify: `src/invoices/invoices.service.ts`, `src/invoices/types/invoice.types.ts`
- Modify: `src/work-orders/work-orders.service.ts`, `src/work-orders/work-orders.module.ts`
- Modify: `src/work-orders/work-orders.create.spec.ts`, `src/work-orders/work-orders.quotes.spec.ts`, `src/work-orders/work-orders.steps.spec.ts` (yalnız constructor mock'u)
- Test: `src/invoices/invoices.quote-draft.spec.ts`

**Interfaces:**
- Produces: `InvoicesService.syncQuoteDraft(input: SyncQuoteDraftInput): Promise<'created' | 'updated' | 'removed' | 'skipped'>`
- `SyncQuoteDraftInput { organizationId: ObjectId; customerId: ObjectId | null; workOrderId: ObjectId; workOrderCode: string; approvedQuoteId: string | null; approvedAmount: number | null /* TL */; quoteTitle: string | null; actorName: string }`
- **Not (2026-10-01, plan sonrası değişiklik):** teklifler artık kalemli (`lines`, `subtotal`, `discount`, `vatRate`, `vatAmount`) ve `approvedAmount` **KDV dahil**. Uygularken `approvedAmount` yerine onaylı teklifin kendisini geçir; taslak faturayı teklif kalemleri + `vatRate` + iskontodan kur (bkz. spec "Teklif onaylanınca" maddesi). Aşağıdaki testlerdeki `approvedAmount` beklentilerini buna göre uyarla.

- [ ] **Step 1: Failing test**

`src/invoices/invoices.quote-draft.spec.ts`:

```ts
import { Db, MongoClient, ObjectId } from 'mongodb';
import { CUSTOMERS_COLLECTION } from '../customers/documents/customer.document';
import { LedgerService } from '../ledger/ledger.service';
import { fakeDatabase } from '../test-utils/fake-database';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { INVOICES_COLLECTION } from './documents/invoice.document';
import { InvoicesService } from './invoices.service';

describe('InvoicesService teklif taslagi', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: InvoicesService;
  const organizationId = new ObjectId();
  const customerId = new ObjectId();
  const workOrderId = new ObjectId();

  const sync = (overrides: Partial<Parameters<InvoicesService['syncQuoteDraft']>[0]> = {}) =>
    service.syncQuoteDraft({
      organizationId,
      customerId,
      workOrderId,
      workOrderCode: 'İE-2026-0007',
      approvedQuoteId: 'tk-1',
      approvedAmount: 12500.5,
      quoteTitle: 'Bahçe kapısı',
      actorName: 'Patron',
      ...overrides,
    });

  const drafts = () =>
    db
      .collection(INVOICES_COLLECTION)
      .find({ workOrderId, deletedAt: null })
      .toArray();

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
    const database = fakeDatabase(client, db);
    service = new InvoicesService(database, new LedgerService(database));
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(INVOICES_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).deleteMany({});
    await db.collection(CUSTOMERS_COLLECTION).insertOne({
      _id: customerId,
      organizationId,
      code: 'CR-0001',
      name: 'Ahmet Bey',
      type: 'musteri',
      currency: 'TRY',
      balance: 0,
      deletedAt: null,
    });
  });

  it('onayda taslak olusturur: tek kalem, KDV haric tutar, %20', async () => {
    expect(await sync()).toBe('created');
    const [draft] = await drafts();

    expect(draft.status).toBe('taslak');
    expect(draft.quoteId).toBe('tk-1');
    expect(draft.lines).toHaveLength(1);
    expect(draft.lines[0]).toMatchObject({
      description: 'İE-2026-0007 — Bahçe kapısı',
      quantity: 1,
      unit: 'C62',
      unitPrice: 1250050,
      vatRate: 20,
    });
    expect(draft.totals.payable).toBe(1500060);
  });

  it('teklif degisince ayni taslagi gunceller', async () => {
    await sync();
    expect(await sync({ approvedQuoteId: 'tk-2', approvedAmount: 9000 })).toBe('updated');
    const list = await drafts();
    expect(list).toHaveLength(1);
    expect(list[0].quoteId).toBe('tk-2');
    expect(list[0].lines[0].unitPrice).toBe(900000);
  });

  it('onay geri alininca taslagi siler', async () => {
    await sync();
    expect(await sync({ approvedQuoteId: null, approvedAmount: null })).toBe('removed');
    expect(await drafts()).toHaveLength(0);
  });

  it('kesilmis faturaya dokunmaz', async () => {
    await sync();
    await db
      .collection(INVOICES_COLLECTION)
      .updateOne({ workOrderId }, { $set: { status: 'kesildi' } });

    expect(await sync({ approvedQuoteId: null, approvedAmount: null })).toBe('skipped');
    expect(await sync({ approvedQuoteId: 'tk-3', approvedAmount: 1 })).toBe('skipped');
  });

  it('cari yoksa atlar', async () => {
    expect(await sync({ customerId: null })).toBe('skipped');
  });

  it('doviz caride taslak olusturmaz', async () => {
    await db
      .collection(CUSTOMERS_COLLECTION)
      .updateOne({ _id: customerId }, { $set: { currency: 'EUR' } });
    expect(await sync()).toBe('skipped');
    expect(await drafts()).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Kırmızı** — Run: `npx jest src/invoices/invoices.quote-draft.spec.ts` → FAIL.

- [ ] **Step 3: `syncQuoteDraft`**

`invoice.types.ts` sonuna `SyncQuoteDraftInput` arayüzünü (Interfaces bölümündeki gibi) ekle. `invoices.service.ts` sınıfına (`Logger` importunu ekle, sınıfta `private readonly logger = new Logger(InvoicesService.name);`):

```ts
  /**
   * Teklif onayi -> is emrine bagli taslak satis faturasi. Kesilmis fatura
   * varsa hicbir sey yapmaz; muhasebe karari kullanicinindir.
   */
  async syncQuoteDraft(
    input: SyncQuoteDraftInput,
  ): Promise<'created' | 'updated' | 'removed' | 'skipped'> {
    if (!input.customerId) return 'skipped';

    const existing = await this.collection().findOne({
      organizationId: input.organizationId,
      workOrderId: input.workOrderId,
      quoteId: { $ne: null },
      deletedAt: null,
      status: { $ne: 'iptal' },
    });

    if (existing && existing.status !== 'taslak') {
      this.logger.warn(
        `Teklif degisti ama ${input.workOrderCode} faturasi kesilmis; taslak guncellenmedi`,
      );
      return 'skipped';
    }

    const approved =
      input.approvedQuoteId !== null &&
      input.approvedAmount !== null &&
      input.approvedAmount > 0;

    if (!approved) {
      if (!existing) return 'skipped';
      await this.collection().updateOne(
        { _id: existing._id, status: 'taslak' },
        { $set: { deletedAt: new Date(), updatedAt: new Date() } },
      );
      return 'removed';
    }

    const customer = await this.customers().findOne({
      _id: input.customerId,
      organizationId: input.organizationId,
      deletedAt: null,
    });
    // Doviz caride kur kullanicidan gelmeli; taslak uydurulmaz, elle kesilir.
    if (!customer || resolveCurrency(customer.currency) !== 'TRY') return 'skipped';

    const description = input.quoteTitle
      ? `${input.workOrderCode} — ${input.quoteTitle}`
      : `${input.workOrderCode} teklifi`;
    const draftInput: SaveInvoiceInput = {
      organizationId: input.organizationId,
      direction: 'satis',
      type: 'SATIS',
      customerId: input.customerId,
      issueDate: existing?.issueDate ?? new Date(),
      dueDate: null,
      currency: 'TRY',
      exchangeRate: null,
      lines: [
        {
          productId: null,
          description,
          quantity: 1,
          unit: 'C62',
          unitPrice: Math.round(input.approvedAmount! * 100),
          discountRate: 0,
          vatRate: 20,
          vatExemptionCode: null,
          withholdingCode: null,
          withholdingRate: null,
          specialBase: null,
          specialBaseCode: null,
        },
      ],
      discountTotal: 0,
      workOrderId: input.workOrderId,
      refInvoiceId: null,
      note: null,
      actorName: input.actorName,
    };

    if (existing) {
      await this.collection().updateOne(
        { _id: existing._id, status: 'taslak' },
        {
          $set: {
            ...this.buildBody(draftInput, customer),
            quoteId: input.approvedQuoteId,
            updatedAt: new Date(),
          },
        },
      );
      return 'updated';
    }

    const created = await this.createDraft(draftInput);
    await this.collection().updateOne(
      { _id: created._id },
      { $set: { quoteId: input.approvedQuoteId } },
    );
    return 'created';
  }
```

(`approvedAmount!` lint uyarısı verirse `const amount = input.approvedAmount as number;` ile değiştir.)

- [ ] **Step 4: İş emri servisini bağla**

`work-orders.service.ts`:
- Constructor'a üçüncü parametre: `private readonly invoicesService: InvoicesService,` (import `../invoices/invoices.service`).
- `syncQuoteLedger` metodunun gövdesini değiştir (adı `syncQuoteInvoice` olsun, çağrıldığı yerleri `grep -n "syncQuoteLedger" src/work-orders/work-orders.service.ts` ile bul ve yeniden adlandır):

```ts
  /** Teklif ozeti ile taslak faturayi senkronlar. Hata is emri kararini bozmaz. */
  private async syncQuoteInvoice(
    workOrder: WorkOrderDocument,
    actorName: string,
  ): Promise<void> {
    try {
      const quote = workOrder.quotes?.find(
        (item) => item.id === workOrder.approvedQuoteId,
      );
      const result = await this.invoicesService.syncQuoteDraft({
        organizationId: workOrder.organizationId,
        customerId: workOrder.customerId,
        workOrderId: workOrder._id,
        workOrderCode: workOrder.code,
        approvedQuoteId: workOrder.approvedQuoteId ?? null,
        approvedAmount: workOrder.approvedAmount ?? null,
        quoteTitle: quote?.title ?? null,
        actorName,
      });
      if (result === 'skipped' && !workOrder.customerId) {
        this.logger.warn(`Taslak fatura atlandi: ${workOrder.code} cari müşteri yok`);
      }
    } catch (error) {
      this.logger.warn(
        `Taslak fatura senkronu hata: ${workOrder.code} — ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
```

- `LedgerService` artık bu serviste kullanılmıyorsa constructor'dan ve importtan kaldır; kullanılıyorsa bırak (`grep -n "ledgerService" src/work-orders/work-orders.service.ts`).
- `work-orders.module.ts` importlarına `InvoicesModule` ekle.
- Üç spec dosyasında `new WorkOrdersService(...)` çağrısını yeni imzaya göre güncelle; mock:

```ts
      {
        syncQuoteDraft: jest.fn().mockResolvedValue('skipped'),
      } as unknown as import('../invoices/invoices.service').InvoicesService,
```

(LedgerService parametresi kaldırıldıysa onun mock'unu da sil.) Bu spec'lerde `syncQuoteFatura` beklentisi varsa `syncQuoteDraft` beklentisine çevir.

- [ ] **Step 5: Yeşil**

Run: `npx jest src/invoices src/work-orders` → PASS.

- [ ] **Step 6: Commit**

```bash
npx eslint --fix src/invoices src/work-orders
git add src/invoices src/work-orders/work-orders.service.ts src/work-orders/work-orders.module.ts src/work-orders/work-orders.create.spec.ts src/work-orders/work-orders.quotes.spec.ts src/work-orders/work-orders.steps.spec.ts
git commit -m "feat(api): teklif onayi deftere degil taslak faturaya yazilir"
```

---

### Task 10: Denetim kaydı ve son kontrol

**Files:**
- Modify: `src/audit/types/audit.types.ts`, `src/audit/audit.interceptor.ts`
- Test: `src/audit/audit.accounting.spec.ts`

**Interfaces:**
- Produces: `AuditEntity` yeni üyeler `'invoice' | 'payment' | 'cash_account'` (panel planı Task'ı etiket/rota ekler).

- [ ] **Step 1: Varlıklar ve eylemler**

`audit.types.ts`: `AUDIT_ENTITIES` sonuna `'invoice', 'payment', 'cash_account'`.

`audit.interceptor.ts`:

```ts
const CONTROLLER_ENTITY: Record<string, AuditEntity> = {
  // ...mevcutlar
  InvoicesController: 'invoice',
  PaymentsController: 'payment',
  CashAccountsController: 'cash_account',
};

const ENTITY_LABELS: Record<AuditEntity, string> = {
  // ...mevcutlar
  invoice: 'Fatura',
  payment: 'Tahsilat/ödeme',
  cash_account: 'Kasa/banka hesabı',
};
```

`resolveAction` POST dalına `return 'create'`'ten önce:

```ts
      if (path.endsWith('/issue') || path.endsWith('/cancel')) return 'status';
      if (path.endsWith('/allocate') || path.endsWith('/archive')) return 'update';
      if (path.endsWith('/transfers')) return 'movement';
```

`write()` içinde `code` okunurken fatura numarasını da al:

```ts
    const code =
      typeof body?.code === 'string'
        ? body.code
        : typeof body?.number === 'string'
          ? body.number
          : null;
```

- [ ] **Step 2: Test**

Interceptor için mevcut test yok; `resolveAction` private olduğu için tip dönüşümüyle çağrılır. `src/audit/audit.accounting.spec.ts`:

```ts
import { AuditInterceptor } from './audit.interceptor';

describe('AuditInterceptor muhasebe eylemleri', () => {
  const interceptor = new AuditInterceptor(
    {} as never,
    {} as never,
  ) as unknown as { resolveAction(method: string, url: string): string | null };

  it.each([
    ['POST', '/invoices/abc/issue', 'status'],
    ['POST', '/invoices/abc/cancel', 'status'],
    ['POST', '/payments/abc/allocate', 'update'],
    ['POST', '/cash-accounts/abc/archive', 'update'],
    ['POST', '/cash-accounts/transfers', 'movement'],
    ['POST', '/payments', 'create'],
  ])('%s %s -> %s', (method, url, expected) => {
    expect(interceptor.resolveAction(method, url)).toBe(expected);
  });
});
```

(Constructor `AuditService, UsersService` alır; ikisi de bu testte kullanılmaz.)

Run: `npx jest src/audit` → PASS.

- [ ] **Step 3: Tüm suite, tip, lint, build**

```bash
npx jest
npx tsc --noEmit -p tsconfig.json
npx eslint src
npm run build
```

Expected: hepsi temiz. `RegisterPage` benzeri yük kaynaklı zaman aşımı olursa ilgili dosyayı tek başına tekrar çalıştırıp raporla.

- [ ] **Step 4: Commit**

```bash
git add src/audit
git commit -m "feat(api): fatura, tahsilat ve kasa islemleri denetim kaydina girer"
```

- [ ] **Step 5: `docs/api.md` güncelle**

`docs/api.md` mevcut uç listesine Task 3, 5–8'deki uçları (yöntem, yol, yetki, kuruş notu) ekle; commit:

```bash
git add docs/api.md
git commit -m "docs(api): on muhasebe uclari"
```

---

## Self-review notları

- Spec 1A kapsamı: firma fatura bilgisi (T3), cari alanları (T4), fatura modeli + hesap + tür kuralları (T2, T5), numaralama + kes/iptal + defter (T6), kasa/banka + virman (T7), tahsilat/ödeme + dağıtım + avans + iptal (T8), teklif → taslak (T9), denetim (T10), transaction altyapısı (T1). İş emri ekranı ve tüm UI panel planında.
- Bilinçli sapmalar plan başında listelendi (paidAmount önbelleği, yazdırma panelde, open-invoices yolu, manuel hareket ucu korunur, varsayılan kasa tembel açılır, `ters_kayit` tipi).
- Tipler: `InvoiceDocument.paidAmount`, `ISSUED_STATUSES`, `ledgerTypeFor`, `PostMovementInput`, `AllocationInput` görevler arasında aynı adlarla kullanıldı.
