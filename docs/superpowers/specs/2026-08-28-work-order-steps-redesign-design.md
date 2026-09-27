# İş Emri Adım Sadeleştirmesi + Süreç Timeline'ı

Tarih: 2026-08-28
Kapsam: `api.imalathanem.com` + `panel.imalathanem.com` (mobil uygulama iş emri adımlarını kullanmıyor, kapsam dışı)

## Amaç

Üretim, sevkiyat ve montaj adımları tek bir işe indirgenir: **sorumlu kişi ataması + o adımın notu**. Adım formlarındaki diğer alanlar (ürün, miktar, birim, termin, teslim adresi, montaj tarihi, müşteri onayı) kaldırılır. Tamamlanan her adım, süreç kartının altındaki bir timeline'da girilen detaylarıyla birlikte görünür.

## Kararlar

- Usta/şoför ataması **ekip listesinden seçimle** yapılır (serbest metin değil). İstemci yalnızca `userId` gönderir; ismi sunucu çözüp adım verisine denormalize eder.
- Ölçü ve teklif adımları değişmez.
- Eski kayıtlar migrate edilmez; timeline eski `data` şekillerini tolere eder.

## 1. Veri modeli (api)

`src/common/work-order/work-order-step.constants.ts`:

```ts
export interface ImalatStepData {
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}

export interface TeslimatStepData {
  driverId: string | null;
  driverName: string | null;
  notes: string | null;
}

export interface MontajStepData {
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}
```

- `ImalatStepData` artık `Record<string, never>` değil: üretim adımının kendi verisi var.
- `STEP_DATE_FIELDS`: `imalat: []`, `teslimat: []`, `montaj: []`. (`deliveredAt` ve `installedAt` alanları kalktığı için listede kalmaları Date↔ISO dönüşümünü bozar.)
- `STEP_TO_STATUS` değişmez.

### DTO'lar

`src/work-orders/dto/steps/imalat-step.dto.ts`:

```ts
export class ImalatStepDto {
  @IsMongoId({ message: 'Usta seçin' })
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
```

`teslimat-step.dto.ts` aynı şekilde `driverId` (`@IsMongoId({ message: 'Şoför seçin' })`) + `notes`.
`montaj-step.dto.ts` aynı şekilde `assigneeId` + `notes`.

Düşen alanlar:

| Adım | Kalkan alanlar |
|---|---|
| imalat | `productId`, `productName`, `quantity`, `unit`, `dueDate`, `assigneeName` (serbest metin) |
| teslimat | `deliveredAt`, `address`, `driverName` (serbest metin) |
| montaj | `installedAt`, `teamName`, `customerApproved` |

**Sonuçlar:** Ürün/miktar/birim/termin girişi yalnızca `EditWorkOrderDialog`'da kalır (orada zaten mevcut). Montajda "müşteri onayladı" işareti tamamen kaybolur.

## 2. Ekip listesi ucu

`GET /work-orders/step-members/:key` — `key` ∈ `imalat | teslimat | montaj`.

- Sunucu `STEP_TO_ROLES[key]` ile rolü türetir; organizasyondaki o role sahip kullanıcılar + `owner` döner.
- Yanıt: `{ id, name, role }[]`.
- Yetki `assertStepRole(authUser.role, key)` ile aynı: adımı kaydedebilen listeyi görür. (`GET /users` owner'a kapalı olduğu için usta/şoför bu ucu kullanır — `GET /shipping/drivers` ile aynı gerekçe.)
- Geçersiz `key` → 404, `toStepKey` ile aynı davranış.

## 3. `toStepPayload` (controller)

Üç dal da ortak bir `resolveStepMember(organizationId, memberId, key)` yardımcısını çağırır:

- Kullanıcı organizasyonda mı, silinmemiş mi, rolü `STEP_TO_ROLES[key]` içinde mi ya da `owner` mı — değilse `BadRequestException`.
- Döner: `{ id, name }`.

Dallar:

```
imalat   → data: { assigneeId, assigneeName, notes }, fields: { assigneeName }
teslimat → data: { driverId, driverName, notes }
montaj   → data: { assigneeId, assigneeName, notes }
```

Üretim adımı üst düzey `assigneeName` alanını da güncellemeye devam eder; liste ve rapor ekranları sorumluyu bu alandan okuyor. İmalat dalındaki `resolveProduct` / `assertUnitAllowed` çağrıları kalkar (fonksiyonların kendisi create/update tarafından kullanılıyorsa yerinde kalır).

## 4. Panel

### Şemalar

`src/schemas/work-order-step.schema.ts` — DTO'ların aynası:

```ts
export const imalatStepSchema = z.object({
  assigneeId: z.string().min(1, 'Usta seçin'),
  notes: z.string().trim().max(2000).optional(),
})
// teslimatStepSchema: driverId + notes
// montajStepSchema: assigneeId + notes
```

### Ortak bileşen

`src/components/work-orders/steps/StepMemberSelect.tsx`:

- Prop: `stepKey`, `value`, `onChange`, `disabled`, `error`, `label`.
- `useQuery({ queryKey: ['work-orders', 'step-members', stepKey] })` → `workOrdersService.listStepMembers(stepKey)`.
- Yükleniyor / boş liste ("Bu role atanmış ekip üyesi yok") / hata durumları bileşen içinde.

### Formlar

`ImalatStepForm`, `TeslimatStepForm`, `MontajStepForm` üçü de aynı iskelete iner: bir `StepMemberSelect` + bir `notes` textarea. `ProductPicker`, miktar, birim, termin, adres, tarih alanları ve müşteri onayı kutusu silinir. `ImalatStepForm` içindeki stok sorgusu ve birim eşleme mantığı da gider.

`steps/index.ts` hint metinleri:

- imalat: "İşi yapacak usta ve üretim süreci notları."
- teslimat: "Sevkiyatı yapacak şoför ve sevkiyat notları."
- montaj: "Montajı yapacak usta ve montaj notları."

### Timeline

`src/components/process/ProcessTimeline.tsx`, `WorkOrderStepWizard` içinde formun ve gezinme butonlarının altında.

- Kaynak: `order.steps.filter(step => step.status === 'tamamlandi')`, dizi sırasıyla.
- Satır: adım etiketi (`PROCESS_STEP_LABELS`), `savedBy`, `savedAt` (`formatDateTimeTr`) ve `data` detayı.
- Detay eşlemesi adım başına bilinen alan listesiyle yapılır:
  - olcu → `measuredAt`, `dimensions`, `notes`
  - teklif → onaylı teklifin başlığı + tutarı (`order.quotes` üzerinden)
  - imalat → `assigneeName`, `notes`
  - teslimat → `driverName`, `notes`
  - montaj → `assigneeName`, `notes`
- Eski kayıt toleransı: listeye eski alanlar da eklenir (`address`, `teamName`, `customerApproved`, `deliveredAt`, `installedAt`); dolu olmayan ve tanınmayan anahtarlar atlanır. Migrasyon yok.
- Tamamlanmış adım yoksa bileşen hiçbir şey çizmez.

Kaynak neden `steps`, `activity` değil: `activity[]` yalnızca mesaj metni tutuyor, yapısal veri yok.

## 5. Testler

- api: `work-orders.steps.spec.ts` ve `work-orders.step-validation.spec.ts` yeni gövdelere göre güncellenir; `step-members` ucu için rol/filtre testi; `resolveStepMember` için yanlış rol ve başka organizasyon vakası.
- panel: `WorkOrderStepWizard.test.tsx`, `process-order.test.tsx` güncellenir; `ProcessTimeline` için tamamlanmış adım detayı ve eski `data` şekli testi.

## 6. Uyum ve dağıtım

- DTO'larda `forbidNonWhitelisted` açık: eski panel yeni API'ye eski alanları gönderirse 400 alır. **api ve panel birlikte deploy edilmeli.**
- Veri migrasyonu yok; eski `steps[].data` kayıtları olduğu gibi kalır ve timeline'da salt-okunur görünür.
- Yarım kalmış (henüz kaydedilmemiş) adımlar etkilenmez: formlar boş kurulur.
