# İş Emri Adım Sadeleştirmesi + Süreç Timeline'ı — Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Üretim, sevkiyat ve montaj adımlarını "ekipten sorumlu seçimi + adım notu" ikilisine indirmek ve tamamlanan adımların detayını süreç kartının altında bir timeline'da göstermek.

**Architecture:** İki ayrı git deposu var (`api.imalathanem.com` NestJS + MongoDB, `panel.imalathanem.com` React/Vite). Adım gövdeleri global `ValidationPipe` yerine `WorkOrdersController` içinde `:key`'e göre `plainToInstance` + `validate` ile doğrulanır; panel tarafındaki zod şemaları bu DTO'ların elle tutulan aynasıdır — her şekil değişikliği iki yere birden yazılır. Atama istemciden yalnızca `userId` olarak gelir; isim sunucuda çözülüp `steps[].data` içine denormalize edilir. Timeline saf istemci tarafı: `order.steps` üzerinden çizilir, yeni endpoint istemez.

**Tech Stack:** NestJS 11, MongoDB driver, class-validator/class-transformer, Jest + mongodb-memory-server (api); React 19, react-hook-form + zod, TanStack Query, Tailwind, Vitest + Testing Library (panel).

## Global Constraints

- Spec: `api.imalathanem.com/docs/superpowers/specs/2026-08-28-work-order-steps-redesign-design.md`
- Ekip seçimi zorunlu, serbest metin isim yok: istemci yalnızca `userId` gönderir, ismi sunucu çözer.
- Ölçü ve teklif adımları değişmez.
- Veri migrasyonu yok. Eski `steps[].data` kayıtları (`address`, `teamName`, `customerApproved`, `deliveredAt`, `installedAt`) olduğu gibi kalır; timeline bunları tolere eder.
- `forbidNonWhitelisted` açık: api ve panel birlikte deploy edilmeli. Bu kısıtı `docs/api.md` içinde yazılı bırak.
- Kod yorumları Türkçe ama **ASCII** yazılır (mevcut dosyalardaki kural: "Uretim adimi..."), kullanıcıya görünen metinler tam Türkçe karakterle.
- `git` komutları ilgili deponun kökünde çalıştırılır — repo kökleri `api.imalathanem.com/` ve `panel.imalathanem.com/`, üst klasör repo değildir.

---

## File Structure

**api.imalathanem.com**
- Modify `src/common/work-order/work-order-step.constants.ts` — üç adımın `data` arayüzü + `STEP_DATE_FIELDS`
- Modify `src/work-orders/dto/steps/imalat-step.dto.ts`, `teslimat-step.dto.ts`, `montaj-step.dto.ts` — gövde şekli
- Modify `src/work-orders/work-orders.controller.ts` — `resolveStepMember`, `toStepPayload`, `GET step-members/:key`
- Modify `src/work-orders/work-orders.step-validation.spec.ts` — controller testleri
- Modify `docs/api.md` — adım gövdesi tablosu + yeni uç

**panel.imalathanem.com**
- Modify `src/schemas/work-order-step.schema.ts` — üç zod şeması
- Modify `src/types/work-order.types.ts` — `StepMember`
- Modify `src/services/work-orders.service.ts` — `listStepMembers`
- Create `src/components/work-orders/steps/StepMemberSelect.tsx` — ortak ekip seçici
- Create `src/components/work-orders/steps/StepMemberSelect.test.tsx`
- Modify `src/components/work-orders/steps/ImalatStepForm.tsx`, `TeslimatStepForm.tsx`, `MontajStepForm.tsx`, `index.ts`
- Create `src/components/process/ProcessTimeline.tsx` — tamamlanan adım detayları
- Create `src/components/process/ProcessTimeline.test.tsx`
- Modify `src/components/work-orders/WorkOrderStepWizard.tsx` — timeline'ı süreç kartına ekler
- Modify `src/components/work-orders/WorkOrderStepWizard.test.tsx`

---

### Task 1: Adım veri tipleri ve DTO'lar (api)

**Files:**
- Modify: `api.imalathanem.com/src/common/work-order/work-order-step.constants.ts`
- Modify: `api.imalathanem.com/src/work-orders/dto/steps/imalat-step.dto.ts`
- Modify: `api.imalathanem.com/src/work-orders/dto/steps/teslimat-step.dto.ts`
- Modify: `api.imalathanem.com/src/work-orders/dto/steps/montaj-step.dto.ts`

**Interfaces:**
- Consumes: yok (ilk görev)
- Produces: `ImalatStepData`, `TeslimatStepData`, `MontajStepData` arayüzleri; `ImalatStepDto { assigneeId: string; notes?: string | null }`, `MontajStepDto { assigneeId: string; notes?: string | null }`, `TeslimatStepDto { driverId: string; notes?: string | null }`. Task 2 bunları kullanır.

> Bu görev tek başına derlenmez: `work-orders.controller.ts` hâlâ eski alanları okuyor. Derleme ve testler Task 2 sonunda yeşile döner — bu yüzden Task 1 ve Task 2 tek commit'te (Task 2'nin sonunda) kapanır.

- [ ] **Step 1: `work-order-step.constants.ts` içindeki üç `data` arayüzünü değiştir**

`ImalatStepData`, `TeslimatStepData`, `MontajStepData` tanımlarını (mevcut hâlleri: `ImalatStepData = Record<string, never>`, `TeslimatStepData` = deliveredAt/address/driverName, `MontajStepData` = installedAt/teamName/customerApproved) şunlarla değiştir:

```ts
/** Uretim adimi: isi yapacak usta ekipten secilir, uretim notu serbest metin. */
export interface ImalatStepData {
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}

/** Sevkiyat adimi: sofor ekipten secilir, sevkiyat notu serbest metin. */
export interface TeslimatStepData {
  driverId: string | null;
  driverName: string | null;
  notes: string | null;
}

/** Montaj adimi: usta ekipten secilir, montaj notu serbest metin. */
export interface MontajStepData {
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
}
```

`ImalatStepData` artık boş değil; üstündeki `/** Uretim adimi is emrinin ust duzey alanlarina yazar; data bos kalir. */` yorumunu sil.

- [ ] **Step 2: `STEP_DATE_FIELDS` içindeki ölü tarih alanlarını temizle**

```ts
export const STEP_DATE_FIELDS: Record<ProcessStep, string[]> = {
  olcu: ['measuredAt'],
  teklif: [],
  imalat: [],
  teslimat: [],
  montaj: [],
};
```

(`deliveredAt` ve `installedAt` artık kaydedilmiyor; listede kalmaları `toResponse`'taki Date→ISO dönüşümünü boşa çalıştırır.)

- [ ] **Step 3: `imalat-step.dto.ts` dosyasının tamamını değiştir**

```ts
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Uretim adimi: isi yapacak usta ekipten secilir ve surec notu alinir.
 * Urun/miktar/birim/termin bu adimdan cikti — is emri duzenleme formunda.
 */
export class ImalatStepDto {
  @IsMongoId({ message: 'Usta seçin' })
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
```

- [ ] **Step 4: `teslimat-step.dto.ts` dosyasının tamamını değiştir**

```ts
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/** Sevkiyat adimi: sofor atamasi ve sevkiyat notu. */
export class TeslimatStepDto {
  @IsMongoId({ message: 'Şoför seçin' })
  driverId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
```

- [ ] **Step 5: `montaj-step.dto.ts` dosyasının tamamını değiştir**

```ts
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

/** Montaj adimi: usta atamasi ve montaj notu. */
export class MontajStepDto {
  @IsMongoId({ message: 'Usta seçin' })
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
```

- [ ] **Step 6: Derlemenin yalnızca controller'da kırıldığını doğrula**

Run: `cd api.imalathanem.com && npx tsc --noEmit -p tsconfig.json`
Expected: FAIL — hatalar yalnızca `src/work-orders/work-orders.controller.ts` içinde (`input.quantity`, `input.address`, `input.customerApproved` gibi artık var olmayan alanlar). Başka dosyada hata çıkarsa o dosya bu plana dahil değil demektir; durup rapor et.

---

### Task 2: Üye çözümü ve `toStepPayload` (api)

**Files:**
- Modify: `api.imalathanem.com/src/work-orders/work-orders.controller.ts:328-497`
- Test: `api.imalathanem.com/src/work-orders/work-orders.step-validation.spec.ts`

**Interfaces:**
- Consumes: Task 1'in DTO'ları ve `data` arayüzleri.
- Produces: `private resolveStepMember(organizationId: ObjectId, memberId: string, key: ProcessStep): Promise<{ id: string; name: string }>`; `toStepPayload` yeni imzası `(organizationId: ObjectId, key: ProcessStep, dto: object)` — `workOrderId` parametresi kalkar. Task 3 aynı filtre mantığını tekrar kullanır.

- [ ] **Step 1: Testleri yaz (kırmızı)**

`work-orders.step-validation.spec.ts` içinde controller kurulumundaki `UsersService` mock'unu ekip listesi dönecek şekilde genişlet. `const controller = new WorkOrdersController(...)` çağrısının üstüne ve içine:

```ts
const ustaId = new ObjectId();
const soforId = new ObjectId();

const findByOrganization = jest.fn().mockResolvedValue([
  { _id: ustaId, name: 'Ali Usta', role: 'usta', status: 'active' },
  { _id: soforId, name: 'Veli Şoför', role: 'sofor', status: 'active' },
]);

const controller = new WorkOrdersController(
  { saveStep, toResponse } as unknown as WorkOrdersService,
  {
    findById: jest.fn().mockResolvedValue({ name: 'Burak' }),
    findByOrganization,
  } as unknown as UsersService,
  {} as CustomersService,
  {} as StockService,
  {} as OrganizationsService,
);
```

Yeni testler (`describe` bloğunun sonuna):

```ts
it('uretim adiminda ustayi cozup adim verisine yazar', async () => {
  await controller.saveStep(authUser('usta'), id, 'imalat', {
    assigneeId: ustaId.toHexString(),
    notes: '  kapak profilleri hazir  ',
  });

  expect(saveStep).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.objectContaining({
      key: 'imalat',
      data: {
        assigneeId: ustaId.toHexString(),
        assigneeName: 'Ali Usta',
        notes: 'kapak profilleri hazir',
      },
      fields: { assigneeName: 'Ali Usta' },
    }),
  );
});

it('sevkiyat adiminda soforu cozer', async () => {
  await controller.saveStep(authUser('sofor'), id, 'teslimat', {
    driverId: soforId.toHexString(),
  });

  expect(saveStep).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.objectContaining({
      key: 'teslimat',
      data: {
        driverId: soforId.toHexString(),
        driverName: 'Veli Şoför',
        notes: null,
      },
    }),
  );
});

it('montaj adiminda ustayi cozer', async () => {
  await controller.saveStep(authUser('usta'), id, 'montaj', {
    assigneeId: ustaId.toHexString(),
    notes: 'musteri yerinde',
  });

  expect(saveStep).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.objectContaining({
      key: 'montaj',
      data: {
        assigneeId: ustaId.toHexString(),
        assigneeName: 'Ali Usta',
        notes: 'musteri yerinde',
      },
    }),
  );
});

it('adimin rolune sahip olmayan kisiye atama yapilmasini reddeder', async () => {
  await expect(
    controller.saveStep(authUser('owner'), id, 'imalat', {
      assigneeId: soforId.toHexString(),
    }),
  ).rejects.toThrow(BadRequestException);
  expect(saveStep).not.toHaveBeenCalled();
});

it('ekipte olmayan kisiyi reddeder', async () => {
  await expect(
    controller.saveStep(authUser('owner'), id, 'imalat', {
      assigneeId: new ObjectId().toHexString(),
    }),
  ).rejects.toThrow(BadRequestException);
});

it('atama gonderilmezse 400 doner', async () => {
  await expect(
    controller.saveStep(authUser('owner'), id, 'imalat', { notes: 'not' }),
  ).rejects.toThrow(BadRequestException);
  expect(saveStep).not.toHaveBeenCalled();
});

it('adim govdesinde eski alanlari reddeder', async () => {
  await expect(
    controller.saveStep(authUser('owner'), id, 'teslimat', {
      driverId: soforId.toHexString(),
      address: 'Eski alan',
    }),
  ).rejects.toThrow(BadRequestException);
});
```

- [ ] **Step 2: Testleri çalıştır, kırmızı olduklarını gör**

Run: `cd api.imalathanem.com && npx jest src/work-orders/work-orders.step-validation.spec.ts`
Expected: FAIL — derleme hatası (`input.quantity` vb. yok) ya da beklenen `data` şekli tutmuyor.

- [ ] **Step 3: `resolveStepMember` yardımcısını ekle**

`work-orders.controller.ts` içinde `assertStepRole` metodunun hemen altına:

```ts
/**
 * Adim atamasi ekipten secilir: istemci yalnizca id gonderir, ismi burada
 * cozup steps[].data icine denormalize ederiz (liste ekranlari join yapmasin).
 */
private async resolveStepMember(
  organizationId: ObjectId,
  memberId: string,
  key: ProcessStep,
): Promise<{ id: string; name: string }> {
  const users = await this.usersService.findByOrganization(organizationId);
  const member = users.find((user) => user._id.toHexString() === memberId);

  if (!member || member.status !== 'active') {
    throw new BadRequestException('Seçilen kişi ekipte bulunamadı');
  }

  if (member.role !== 'owner' && !STEP_TO_ROLES[key].includes(member.role)) {
    throw new BadRequestException('Seçilen kişi bu adımın rolüne sahip değil');
  }

  return { id: memberId, name: member.name };
}
```

- [ ] **Step 4: `toStepPayload` içindeki üç dalı değiştir**

`teslimat`, `montaj`, `imalat` dallarının tamamını (mevcut hâlleri satır ~435-493) şunlarla değiştir:

```ts
if (key === 'teslimat') {
  const input = dto as TeslimatStepDto;
  const member = await this.resolveStepMember(
    organizationId,
    input.driverId,
    key,
  );

  return {
    data: {
      driverId: member.id,
      driverName: member.name,
      notes: input.notes?.trim() || null,
    },
  };
}

if (key === 'montaj') {
  const input = dto as MontajStepDto;
  const member = await this.resolveStepMember(
    organizationId,
    input.assigneeId,
    key,
  );

  return {
    data: {
      assigneeId: member.id,
      assigneeName: member.name,
      notes: input.notes?.trim() || null,
    },
  };
}

if (key === 'imalat') {
  const input = dto as ImalatStepDto;
  const member = await this.resolveStepMember(
    organizationId,
    input.assigneeId,
    key,
  );

  // Ust duzey assigneeName da guncellenir: liste ve raporlar sorumluyu
  // bu alandan okuyor.
  return {
    data: {
      assigneeId: member.id,
      assigneeName: member.name,
      notes: input.notes?.trim() || null,
    },
    fields: { assigneeName: member.name },
  };
}
```

`toStepPayload` üstündeki `/** Uretim adimi yeni depolama icat etmez... */` yorumunu şununla değiştir:

```ts
/**
 * Adim govdesini steps[].data sekline cevirir. Uretim adimi ayrica is
 * emrinin ust duzey assigneeName alanini gunceller.
 */
```

- [ ] **Step 5: Kullanılmayan `workOrderId` parametresini kaldır**

`toStepPayload` imzasından `workOrderId: ObjectId,` satırını sil (imalat dalı artık `findById` çağırmıyor). Çağrı yerini (satır ~341) güncelle:

```ts
const payload = await this.toStepPayload(organizationId, stepKey, dto);
```

`saveStep` gövdesindeki `const workOrderId = this.toObjectId(id);` satırı kalır — `workOrdersService.saveStep` hâlâ kullanıyor.

- [ ] **Step 6: Testleri çalıştır, yeşile döndüğünü gör**

Run: `cd api.imalathanem.com && npx jest src/work-orders`
Expected: PASS (hem `work-orders.step-validation.spec.ts` hem `work-orders.steps.spec.ts`). `work-orders.steps.spec.ts` servise `data`'yı doğrudan verdiği için değişmemeli; kırmızıya düşerse sebebini raporla, testi körlemesine düzeltme.

- [ ] **Step 7: Derleme ve lint**

Run: `cd api.imalathanem.com && npx tsc --noEmit -p tsconfig.json && npm run lint`
Expected: hata yok.

- [ ] **Step 8: Commit**

```bash
cd api.imalathanem.com
git add src/common/work-order/work-order-step.constants.ts src/work-orders/dto/steps src/work-orders/work-orders.controller.ts src/work-orders/work-orders.step-validation.spec.ts
git commit -m "feat: uretim, sevkiyat ve montaj adimlarini atama + nota indir"
```

---

### Task 3: Ekip listesi ucu (api)

**Files:**
- Modify: `api.imalathanem.com/src/work-orders/work-orders.controller.ts` (`@Get('stats')` ile `@Get(':id')` arası)
- Test: `api.imalathanem.com/src/work-orders/work-orders.step-validation.spec.ts`
- Modify: `api.imalathanem.com/docs/api.md`

**Interfaces:**
- Consumes: Task 2'nin `findByOrganization` mock'u ve `assertStepRole`.
- Produces: `GET /work-orders/step-members/:key` → `{ id: string; name: string; role: UserRole }[]`. Task 4 bu yanıtı tüketir.

- [ ] **Step 1: Testleri yaz (kırmızı)**

`work-orders.step-validation.spec.ts` sonuna:

```ts
describe('step-members ucu', () => {
  it('adimin rolundeki uyeleri ve sahibi doner', async () => {
    findByOrganization.mockResolvedValueOnce([
      { _id: ustaId, name: 'Ali Usta', role: 'usta', status: 'active' },
      { _id: soforId, name: 'Veli Şoför', role: 'sofor', status: 'active' },
      { _id: new ObjectId(), name: 'Sahip', role: 'owner', status: 'active' },
      {
        _id: new ObjectId(),
        name: 'Pasif Usta',
        role: 'usta',
        status: 'disabled',
      },
    ]);

    const members = await controller.stepMembers(authUser('owner'), 'imalat');

    expect(members.map((member) => member.name)).toEqual(['Ali Usta', 'Sahip']);
  });

  it('sevkiyat adiminda soforleri doner', async () => {
    const members = await controller.stepMembers(authUser('sofor'), 'teslimat');

    expect(members.map((member) => member.name)).toEqual(['Veli Şoför']);
  });

  it('adimin rolu olmayan uyeye listeyi vermez', async () => {
    await expect(
      controller.stepMembers(authUser('sofor'), 'imalat'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('tanimsiz adim anahtarini 404 yapar', async () => {
    await expect(
      controller.stepMembers(authUser('owner'), 'kaplama'),
    ).rejects.toThrow(NotFoundException);
  });
});
```

Not: `findByOrganization` Task 2'de `mockResolvedValue` ile kurulduğu için ikinci test varsayılan iki kişilik listeyi görür.

- [ ] **Step 2: Testleri çalıştır, kırmızı olduğunu gör**

Run: `cd api.imalathanem.com && npx jest src/work-orders/work-orders.step-validation.spec.ts -t "step-members"`
Expected: FAIL — `controller.stepMembers is not a function`.

- [ ] **Step 3: Endpoint'i ekle**

`@Get('stats')` metodunun hemen altına (yani `@Get(':id')`'den önce):

```ts
/**
 * Adim atamasi icin ekip listesi. Rol :key'den turer (STEP_TO_ROLES);
 * GET /users owner'a kapali oldugu icin usta/sofor bu ucu kullanir.
 */
@Get('step-members/:key')
async stepMembers(
  @CurrentUser() authUser: AuthenticatedUser,
  @Param('key') key: string,
) {
  const stepKey = this.toStepKey(key);
  this.assertStepRole(authUser.role, stepKey);

  const users = await this.usersService.findByOrganization(
    new ObjectId(authUser.organizationId),
  );
  const roles = STEP_TO_ROLES[stepKey];

  return users
    .filter(
      (user) =>
        user.status === 'active' &&
        (user.role === 'owner' || roles.includes(user.role)),
    )
    .map((user) => ({
      id: user._id.toHexString(),
      name: user.name,
      role: user.role,
    }));
}
```

- [ ] **Step 4: Testleri çalıştır, yeşil olduğunu gör**

Run: `cd api.imalathanem.com && npx jest src/work-orders/work-orders.step-validation.spec.ts`
Expected: PASS.

- [ ] **Step 5: `docs/api.md` güncelle**

Uç tablosunda `PUT | /work-orders/:id/steps/:key` satırının hemen üstüne ekle:

```markdown
| GET | `/work-orders/step-members/:key` | adım ataması için ekip listesi; rol `:key`'den türer |
```

"Süreç adımları" bölümündeki gövde tablosunun `imalat`, `teslimat`, `montaj` satırlarını değiştir:

```markdown
| `imalat` | `assigneeId` zorunlu (rolü `usta` ya da `owner` olan ekip üyesi); `notes` opsiyonel. Usta adı ayrıca iş emrinin üst düzey `assigneeName` alanına yazılır |
| `teslimat` | `driverId` zorunlu (rolü `sofor` ya da `owner`); `notes` opsiyonel |
| `montaj` | `assigneeId` zorunlu (rolü `usta` ya da `owner`); `notes` opsiyonel |
```

"Kurallar" listesinin sonuna iki madde ekle:

```markdown
- Atamada isim istemciden gelmez: `:id` doğrulanır (organizasyonda mı, `active` mi,
  rolü adıma uygun mu) ve isim `steps[].data` içine denormalize edilir.
- Adım gövdeleri `forbidNonWhitelisted` ile doğrulanır: eski alan gönderen istemci
  `400` alır. Bu yüzden api ve panel birlikte deploy edilir. Eski kayıtlardaki
  `address`, `teamName`, `customerApproved`, `deliveredAt`, `installedAt` alanları
  migrate edilmedi; yalnızca okunur (panel timeline'ı gösterir).
```

Ürün/miktar/termin girişinin artık `PATCH /work-orders/:id` üzerinden yapıldığını `imalat` satırı zaten söylüyor; ek paragraf yazma.

- [ ] **Step 6: Commit**

```bash
cd api.imalathanem.com
git add src/work-orders/work-orders.controller.ts src/work-orders/work-orders.step-validation.spec.ts docs/api.md
git commit -m "feat: adim atamasi icin ekip listesi ucu ekle"
```

---

### Task 4: Panel sözleşmesi — tip, şema, servis

**Files:**
- Modify: `panel.imalathanem.com/src/types/work-order.types.ts`
- Modify: `panel.imalathanem.com/src/services/work-orders.service.ts`
- Modify: `panel.imalathanem.com/src/schemas/work-order-step.schema.ts`

**Interfaces:**
- Consumes: Task 3'ün `GET /work-orders/step-members/:key` yanıtı.
- Produces: `StepMember { id: string; name: string; role: UserRole }`; `workOrdersService.listStepMembers(key: ProcessStep): Promise<StepMember[]>`; `imalatStepSchema`/`montajStepSchema` (`{ assigneeId: string; notes?: string }`), `teslimatStepSchema` (`{ driverId: string; notes?: string }`) ve `ImalatStepFormValues`, `TeslimatStepFormValues`, `MontajStepFormValues` tipleri. Task 5 ve 6 bunları kullanır.

- [ ] **Step 1: `StepMember` tipini ekle**

`src/types/work-order.types.ts` içinde `WorkOrderStep` arayüzünün altına:

```ts
/** Adım ataması için ekip listesi satırı (GET /work-orders/step-members/:key). */
export interface StepMember {
  id: string
  name: string
  role: UserRole
}
```

`UserRole`'ü `@/lib/process`'ten içeri al (dosya `ProcessStep`'i zaten oradan alıyor — aynı import satırına ekle).

- [ ] **Step 2: Servise `listStepMembers` ekle**

`src/services/work-orders.service.ts` içinde `saveStep`'in hemen üstüne:

```ts
/** Adım ataması için ekip listesi; rol sunucuda `:key`'den türer. */
async listStepMembers(key: ProcessStep): Promise<StepMember[]> {
  const response = await apiClient.get<StepMember[]>(
    `/work-orders/step-members/${key}`,
  )
  return response.data
},
```

`StepMember`'ı dosyanın başındaki `@/types/work-order.types` import listesine ekle.

- [ ] **Step 3: zod şemalarını değiştir**

`src/schemas/work-order-step.schema.ts` içindeki `imalatStepSchema`, `teslimatStepSchema`, `montajStepSchema` bloklarını şunlarla değiştir (`WORK_ORDER_UNITS` import'u artık kullanılmıyorsa sil):

```ts
export const imalatStepSchema = z.object({
  assigneeId: z.string().min(1, 'Usta seçin'),
  notes: z.string().trim().max(2000).optional(),
})

export type ImalatStepFormValues = z.infer<typeof imalatStepSchema>

export const teslimatStepSchema = z.object({
  driverId: z.string().min(1, 'Şoför seçin'),
  notes: z.string().trim().max(2000).optional(),
})

export type TeslimatStepFormValues = z.infer<typeof teslimatStepSchema>

export const montajStepSchema = z.object({
  assigneeId: z.string().min(1, 'Usta seçin'),
  notes: z.string().trim().max(2000).optional(),
})

export type MontajStepFormValues = z.infer<typeof montajStepSchema>
```

`olcuStepSchema` dokunulmaz.

- [ ] **Step 4: Derlemenin yalnızca adım formlarında kırıldığını doğrula**

Run: `cd panel.imalathanem.com && npx tsc -b --noEmit`
Expected: FAIL — hatalar yalnızca `ImalatStepForm.tsx`, `TeslimatStepForm.tsx`, `MontajStepForm.tsx` içinde. Task 6 bunları kapatır; commit Task 6 sonunda.

---

### Task 5: `StepMemberSelect` bileşeni (panel)

**Files:**
- Create: `panel.imalathanem.com/src/components/work-orders/steps/StepMemberSelect.tsx`
- Test: `panel.imalathanem.com/src/components/work-orders/steps/StepMemberSelect.test.tsx`

**Interfaces:**
- Consumes: Task 4'ün `workOrdersService.listStepMembers` ve `StepMember` tipi.
- Produces: `<StepMemberSelect stepKey id label value onChange disabled? error? fallbackName? />` — `onChange(memberId: string)`. Task 6 üç formda da bunu kullanır.

- [ ] **Step 1: Testi yaz (kırmızı)**

`StepMemberSelect.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StepMemberSelect } from '@/components/work-orders/steps/StepMemberSelect'
import { workOrdersService } from '@/services/work-orders.service'

vi.mock('@/services/work-orders.service', () => ({
  workOrdersService: { listStepMembers: vi.fn() },
}))

function renderSelect(
  props: Partial<Parameters<typeof StepMemberSelect>[0]> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <StepMemberSelect
        stepKey="imalat"
        id="step-imalat-assignee"
        label="Usta"
        value=""
        onChange={() => {}}
        {...props}
      />
    </QueryClientProvider>,
  )
}

describe('adım ekip seçici', () => {
  it('ekip üyelerini seçenek olarak listeler', async () => {
    vi.mocked(workOrdersService.listStepMembers).mockResolvedValue([
      { id: 'u1', name: 'Ali Usta', role: 'usta' },
    ])

    renderSelect()

    expect(
      await screen.findByRole('option', { name: 'Ali Usta' }),
    ).toBeInTheDocument()
    expect(workOrdersService.listStepMembers).toHaveBeenCalledWith('imalat')
  })

  it('liste boşsa uyarı gösterir', async () => {
    vi.mocked(workOrdersService.listStepMembers).mockResolvedValue([])

    renderSelect()

    await waitFor(() =>
      expect(screen.getByText(/ekip üyesi yok/i)).toBeInTheDocument(),
    )
  })

  it('kayıtlı kişi listede yoksa ismini seçenek olarak korur', async () => {
    vi.mocked(workOrdersService.listStepMembers).mockResolvedValue([
      { id: 'u1', name: 'Ali Usta', role: 'usta' },
    ])

    renderSelect({ value: 'u9', fallbackName: 'Ayrılan Usta' })

    expect(
      await screen.findByRole('option', { name: 'Ayrılan Usta' }),
    ).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Testi çalıştır, kırmızı olduğunu gör**

Run: `cd panel.imalathanem.com && npx vitest run src/components/work-orders/steps/StepMemberSelect.test.tsx`
Expected: FAIL — modül bulunamıyor.

- [ ] **Step 3: Bileşeni yaz**

`StepMemberSelect.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import type { ProcessStep } from '@/lib/process'
import { workOrdersService } from '@/services/work-orders.service'

interface StepMemberSelectProps {
  stepKey: ProcessStep
  id: string
  label: string
  value: string
  onChange: (memberId: string) => void
  disabled?: boolean
  error?: string
  /** Kayıtlı kişi ekipten çıkmışsa isim yine de görünsün. */
  fallbackName?: string
}

/**
 * Adım ataması ekipten seçilir; rol sunucuda `:key`'den türediği için
 * bileşen yalnızca adım anahtarını bilir.
 */
export function StepMemberSelect({
  stepKey,
  id,
  label,
  value,
  onChange,
  disabled,
  error,
  fallbackName,
}: StepMemberSelectProps) {
  const membersQuery = useQuery({
    queryKey: ['work-orders', 'step-members', stepKey],
    queryFn: () => workOrdersService.listStepMembers(stepKey),
  })

  const members = membersQuery.data ?? []
  const missing = Boolean(
    value && !members.some((member) => member.id === value),
  )

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        id={id}
        value={value}
        disabled={disabled || membersQuery.isPending}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {membersQuery.isPending ? 'Yükleniyor...' : 'Seçilmedi'}
        </option>
        {missing ? (
          <option value={value}>{fallbackName || 'Ekipten çıkmış kişi'}</option>
        ) : null}
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name}
          </option>
        ))}
      </Select>
      {membersQuery.isError ? (
        <p className="text-[0.8rem] font-medium text-destructive">
          Ekip listesi alınamadı.
        </p>
      ) : null}
      {!membersQuery.isPending &&
      !membersQuery.isError &&
      members.length === 0 ? (
        <p className="text-[0.8rem] text-muted-foreground">
          Bu adıma atanabilecek ekip üyesi yok. Ekip sayfasından üye ekleyin.
        </p>
      ) : null}
      {error ? (
        <p className="text-[0.8rem] font-medium text-destructive">{error}</p>
      ) : null}
    </div>
  )
}
```

- [ ] **Step 4: Testi çalıştır, yeşil olduğunu gör**

Run: `cd panel.imalathanem.com && npx vitest run src/components/work-orders/steps/StepMemberSelect.test.tsx`
Expected: PASS (3 test).

---

### Task 6: Üç adım formunu sadeleştir (panel)

**Files:**
- Modify: `panel.imalathanem.com/src/components/work-orders/steps/ImalatStepForm.tsx`
- Modify: `panel.imalathanem.com/src/components/work-orders/steps/TeslimatStepForm.tsx`
- Modify: `panel.imalathanem.com/src/components/work-orders/steps/MontajStepForm.tsx`
- Modify: `panel.imalathanem.com/src/components/work-orders/steps/index.ts`
- Test: `panel.imalathanem.com/src/components/work-orders/WorkOrderStepWizard.test.tsx`

**Interfaces:**
- Consumes: Task 4'ün şemaları, Task 5'in `StepMemberSelect`.
- Produces: `onSave` yükleri — imalat/montaj `{ assigneeId, notes }`, teslimat `{ driverId, notes }`.

- [ ] **Step 1: Sihirbaz testine sevkiyat formu testi ekle (kırmızı)**

`WorkOrderStepWizard.test.tsx` içindeki servis mock'unu genişlet:

```tsx
vi.mock('@/services/work-orders.service', () => ({
  workOrdersService: { saveStep: vi.fn(), listStepMembers: vi.fn() },
}))
```

`beforeEach` içine varsayılan yanıtı koy:

```tsx
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(workOrdersService.listStepMembers).mockResolvedValue([
    { id: 'u1', name: 'Veli Şoför', role: 'sofor' },
  ])
})
```

Dosyanın sonuna test ekle:

```tsx
it('sevkiyat adımında şoför ve not kaydeder', async () => {
  vi.mocked(workOrdersService.saveStep).mockResolvedValue(ORDER)
  const user = userEvent.setup()
  renderWizard()

  // Seçenekler async geliyor ve liste gelene kadar select disabled:
  // önce option'ı bekle, sonra seç.
  await screen.findByRole('option', { name: 'Veli Şoför' })
  await user.selectOptions(screen.getByLabelText('Şoför'), 'u1')
  await user.type(screen.getByLabelText('Sevkiyat notu'), 'yarın sabah çıkış')
  await user.click(screen.getByRole('button', { name: /Kaydet/ }))

  await waitFor(() =>
    expect(workOrdersService.saveStep).toHaveBeenCalledWith('wo1', 'teslimat', {
      driverId: 'u1',
      notes: 'yarın sabah çıkış',
    }),
  )
})
```

- [ ] **Step 2: Testi çalıştır, kırmızı olduğunu gör**

Run: `cd panel.imalathanem.com && npx vitest run src/components/work-orders/WorkOrderStepWizard.test.tsx`
Expected: FAIL — "Şoför" etiketli alan bulunamıyor (form hâlâ adres istiyor).

- [ ] **Step 3: `ImalatStepForm.tsx` dosyasının tamamını değiştir**

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  imalatStepSchema,
  type ImalatStepFormValues,
} from '@/schemas/work-order-step.schema'
import type { StepFormProps } from './step-form.types'
import { stepText } from './step-data'
import { StepMemberSelect } from './StepMemberSelect'

/**
 * Üretim adımı iki şey sorar: işi yapacak usta ve üretim süreci notu.
 * Ürün, miktar, birim ve termin iş emri düzenleme formunda girilir.
 */
export function ImalatStepForm({
  formId,
  step,
  readOnly,
  onSave,
  onDirtyChange,
}: StepFormProps) {
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ImalatStepFormValues>({
    resolver: zodResolver(imalatStepSchema),
    defaultValues: {
      assigneeId: stepText(step.data?.assigneeId),
      notes: stepText(step.data?.notes),
    },
  })

  return (
    <form
      id={formId}
      /* Kirlilik DOM change olayindan bildirilir: effect icinde setState
         kaskad render yaratir (react-hooks/set-state-in-effect). */
      onChange={() => onDirtyChange(true)}
      className="space-y-4"
      onSubmit={handleSubmit((values) =>
        onSave({
          assigneeId: values.assigneeId,
          notes: values.notes || null,
        }),
      )}
    >
      <Controller
        name="assigneeId"
        control={control}
        render={({ field }) => (
          <StepMemberSelect
            stepKey="imalat"
            id="step-imalat-assignee"
            label="Usta"
            value={field.value ?? ''}
            onChange={(memberId) => {
              onDirtyChange(true)
              field.onChange(memberId)
            }}
            disabled={readOnly}
            error={errors.assigneeId?.message}
            fallbackName={stepText(step.data?.assigneeName)}
          />
        )}
      />
      <Controller
        name="notes"
        control={control}
        render={({ field }) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor="step-imalat-notes">Üretim notu</Label>
            <Textarea
              id="step-imalat-notes"
              value={field.value ?? ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
              rows={3}
              disabled={readOnly}
              placeholder="Üretim sürecinde olan biten"
            />
          </div>
        )}
      />
    </form>
  )
}
```

- [ ] **Step 4: `TeslimatStepForm.tsx` dosyasının tamamını değiştir**

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  teslimatStepSchema,
  type TeslimatStepFormValues,
} from '@/schemas/work-order-step.schema'
import type { StepFormProps } from './step-form.types'
import { stepText } from './step-data'
import { StepMemberSelect } from './StepMemberSelect'

/** Sevkiyat adımı: şoför ataması ve sevkiyat notu. */
export function TeslimatStepForm({
  formId,
  step,
  readOnly,
  onSave,
  onDirtyChange,
}: StepFormProps) {
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<TeslimatStepFormValues>({
    resolver: zodResolver(teslimatStepSchema),
    defaultValues: {
      driverId: stepText(step.data?.driverId),
      notes: stepText(step.data?.notes),
    },
  })

  return (
    <form
      id={formId}
      /* Kirlilik DOM change olayindan bildirilir: effect icinde setState
         kaskad render yaratir (react-hooks/set-state-in-effect). */
      onChange={() => onDirtyChange(true)}
      className="space-y-4"
      onSubmit={handleSubmit((values) =>
        onSave({
          driverId: values.driverId,
          notes: values.notes || null,
        }),
      )}
    >
      <Controller
        name="driverId"
        control={control}
        render={({ field }) => (
          <StepMemberSelect
            stepKey="teslimat"
            id="step-teslimat-driver"
            label="Şoför"
            value={field.value ?? ''}
            onChange={(memberId) => {
              onDirtyChange(true)
              field.onChange(memberId)
            }}
            disabled={readOnly}
            error={errors.driverId?.message}
            fallbackName={stepText(step.data?.driverName)}
          />
        )}
      />
      <Controller
        name="notes"
        control={control}
        render={({ field }) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor="step-teslimat-notes">Sevkiyat notu</Label>
            <Textarea
              id="step-teslimat-notes"
              value={field.value ?? ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
              rows={3}
              disabled={readOnly}
              placeholder="Çıkış saati, araç, teslim sırasında olanlar"
            />
          </div>
        )}
      />
    </form>
  )
}
```

- [ ] **Step 5: `MontajStepForm.tsx` dosyasının tamamını değiştir**

```tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  montajStepSchema,
  type MontajStepFormValues,
} from '@/schemas/work-order-step.schema'
import type { StepFormProps } from './step-form.types'
import { stepText } from './step-data'
import { StepMemberSelect } from './StepMemberSelect'

/** Montaj adımı: usta ataması ve montaj notu. */
export function MontajStepForm({
  formId,
  step,
  readOnly,
  onSave,
  onDirtyChange,
}: StepFormProps) {
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<MontajStepFormValues>({
    resolver: zodResolver(montajStepSchema),
    defaultValues: {
      assigneeId: stepText(step.data?.assigneeId),
      notes: stepText(step.data?.notes),
    },
  })

  return (
    <form
      id={formId}
      /* Kirlilik DOM change olayindan bildirilir: effect icinde setState
         kaskad render yaratir (react-hooks/set-state-in-effect). */
      onChange={() => onDirtyChange(true)}
      className="space-y-4"
      onSubmit={handleSubmit((values) =>
        onSave({
          assigneeId: values.assigneeId,
          notes: values.notes || null,
        }),
      )}
    >
      <Controller
        name="assigneeId"
        control={control}
        render={({ field }) => (
          <StepMemberSelect
            stepKey="montaj"
            id="step-montaj-assignee"
            label="Usta"
            value={field.value ?? ''}
            onChange={(memberId) => {
              onDirtyChange(true)
              field.onChange(memberId)
            }}
            disabled={readOnly}
            error={errors.assigneeId?.message}
            fallbackName={stepText(step.data?.assigneeName)}
          />
        )}
      />
      <Controller
        name="notes"
        control={control}
        render={({ field }) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor="step-montaj-notes">Montaj notu</Label>
            <Textarea
              id="step-montaj-notes"
              value={field.value ?? ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
              rows={3}
              disabled={readOnly}
              placeholder="Montajda yapılanlar, eksikler"
            />
          </div>
        )}
      />
    </form>
  )
}
```

- [ ] **Step 6: `steps/index.ts` hint metinlerini güncelle**

`STEP_FORMS` içindeki üç `hint` değerini değiştir (diğer alanlar aynı kalır):

```ts
  imalat: {
    Component: ImalatStepForm,
    hint: 'İşi yapacak usta ve üretim süreci notları.',
  },
  teslimat: {
    Component: TeslimatStepForm,
    hint: 'Sevkiyatı yapacak şoför ve sevkiyat notları.',
  },
  montaj: {
    Component: MontajStepForm,
    hint: 'Montajı yapacak usta ve montaj notları.',
  },
```

- [ ] **Step 7: Panel testlerini ve derlemeyi çalıştır**

Run: `cd panel.imalathanem.com && npx vitest run && npx tsc -b --noEmit && npm run lint`
Expected: PASS / hata yok. `step-data.ts` içindeki `stepBool` artık hiçbir yerde kullanılmıyorsa dosyadan sil; `toDateInput` ölçü formunda kalır.

- [ ] **Step 8: Commit**

```bash
cd panel.imalathanem.com
git add src/types/work-order.types.ts src/services/work-orders.service.ts src/schemas/work-order-step.schema.ts src/components/work-orders/steps src/components/work-orders/WorkOrderStepWizard.test.tsx
git commit -m "feat: uretim, sevkiyat ve montaj adim formlarini atama + nota indir"
```

---

### Task 7: Süreç timeline'ı (panel)

**Files:**
- Create: `panel.imalathanem.com/src/components/process/ProcessTimeline.tsx`
- Test: `panel.imalathanem.com/src/components/process/ProcessTimeline.test.tsx`
- Modify: `panel.imalathanem.com/src/components/work-orders/WorkOrderStepWizard.tsx`
- Test: `panel.imalathanem.com/src/components/work-orders/WorkOrderStepWizard.test.tsx`

**Interfaces:**
- Consumes: `WorkOrder`, `WorkOrderStep` tipleri; Task 1'in yeni `data` alan adları.
- Produces: `<ProcessTimeline order={order} />`.

- [ ] **Step 1: Testi yaz (kırmızı)**

`ProcessTimeline.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ProcessTimeline } from '@/components/process/ProcessTimeline'
import type { WorkOrder } from '@/types/work-order.types'

const BASE: WorkOrder = {
  id: 'wo1',
  code: 'İE-2026-0001',
  title: 'Test işi',
  customerId: null,
  customerName: 'Test Mobilya',
  productId: null,
  productName: '',
  quantity: null,
  unit: null,
  status: 'sevkiyatta',
  progress: 60,
  dueDate: null,
  createdAt: '',
  updatedAt: '',
  assigneeName: 'Ali Usta',
  note: null,
  quotes: [],
  approvedQuoteId: null,
  approvedAmount: null,
  steps: [],
  activity: [],
}

function orderWith(steps: WorkOrder['steps']): WorkOrder {
  return { ...BASE, steps }
}

describe('süreç timeline', () => {
  it('tamamlanan adımın detayını gösterir', () => {
    render(
      <ProcessTimeline
        order={orderWith([
          {
            key: 'imalat',
            order: 0,
            status: 'tamamlandi',
            data: {
              assigneeId: 'u1',
              assigneeName: 'Ali Usta',
              notes: 'kapaklar hazır',
            },
            savedAt: '2026-03-01T10:00:00.000Z',
            savedBy: 'Burak',
          },
        ])}
      />,
    )

    expect(screen.getByText('Üretim')).toBeInTheDocument()
    expect(screen.getByText('Ali Usta')).toBeInTheDocument()
    expect(screen.getByText('kapaklar hazır')).toBeInTheDocument()
    expect(screen.getByText(/Burak/)).toBeInTheDocument()
  })

  it('tamamlanmamış adımı çizmez', () => {
    render(
      <ProcessTimeline
        order={orderWith([
          {
            key: 'montaj',
            order: 0,
            status: 'bekliyor',
            data: null,
            savedAt: null,
            savedBy: null,
          },
        ])}
      />,
    )

    expect(screen.queryByText('Montaj')).not.toBeInTheDocument()
  })

  it('eski kayıtların alanlarını da gösterir', () => {
    render(
      <ProcessTimeline
        order={orderWith([
          {
            key: 'teslimat',
            order: 0,
            status: 'tamamlandi',
            data: {
              address: 'Eski Mah. No:3',
              driverName: 'Veli Şoför',
              deliveredAt: '2026-03-02T09:00:00.000Z',
            },
            savedAt: '2026-03-02T09:05:00.000Z',
            savedBy: 'Burak',
          },
        ])}
      />,
    )

    expect(screen.getByText('Eski Mah. No:3')).toBeInTheDocument()
    expect(screen.getByText('Veli Şoför')).toBeInTheDocument()
  })

  it('onaylı teklifi teklif adımının detayı olarak gösterir', () => {
    render(
      <ProcessTimeline
        order={{
          ...orderWith([
            {
              key: 'teklif',
              order: 0,
              status: 'tamamlandi',
              data: {},
              savedAt: '2026-02-20T08:00:00.000Z',
              savedBy: 'Burak',
            },
          ]),
          approvedQuoteId: 'q1',
          quotes: [
            {
              id: 'q1',
              no: 1,
              title: 'Mutfak dolabı',
              amount: 45000,
              validUntil: null,
              note: null,
              status: 'onaylandi',
              createdAt: '',
              createdBy: 'Burak',
              decidedAt: null,
              decidedBy: null,
            },
          ],
        }}
      />,
    )

    expect(screen.getByText('Mutfak dolabı')).toBeInTheDocument()
  })

  it('tamamlanan adım yoksa hiçbir şey çizmez', () => {
    const { container } = render(<ProcessTimeline order={orderWith([])} />)

    expect(container).toBeEmptyDOMElement()
  })
})
```

- [ ] **Step 2: Testi çalıştır, kırmızı olduğunu gör**

Run: `cd panel.imalathanem.com && npx vitest run src/components/process/ProcessTimeline.test.tsx`
Expected: FAIL — modül bulunamıyor.

- [ ] **Step 3: Bileşeni yaz**

`ProcessTimeline.tsx`:

```tsx
import { PROCESS_STEP_LABELS, type ProcessStep } from '@/lib/process'
import { formatDateTimeTr, formatQuoteAmountTr } from '@/lib/work-order'
import type { WorkOrder, WorkOrderStep } from '@/types/work-order.types'

interface ProcessTimelineProps {
  order: WorkOrder
}

interface DetailField {
  key: string
  label: string
  format?: (value: unknown) => string
}

const dateText = (value: unknown) =>
  typeof value === 'string' && value ? formatDateTimeTr(value) : ''

const boolText = (value: unknown) => (value === true ? 'Evet' : '')

/**
 * Adım başına gösterilecek alanlar. Eski kayıtlar migrate edilmedi:
 * artık yazılmayan alanlar (adres, ekip, müşteri onayı, tarihler) listede
 * kalır ki geçmiş iş emirlerinin detayı kaybolmasın.
 */
const STEP_DETAILS: Record<ProcessStep, DetailField[]> = {
  olcu: [
    { key: 'measuredAt', label: 'Ölçü tarihi', format: dateText },
    { key: 'dimensions', label: 'Ölçüler' },
    { key: 'notes', label: 'Not' },
  ],
  teklif: [],
  imalat: [
    { key: 'assigneeName', label: 'Usta' },
    { key: 'notes', label: 'Üretim notu' },
  ],
  teslimat: [
    { key: 'driverName', label: 'Şoför' },
    { key: 'notes', label: 'Sevkiyat notu' },
    { key: 'deliveredAt', label: 'Teslim tarihi', format: dateText },
    { key: 'address', label: 'Teslim adresi' },
  ],
  montaj: [
    { key: 'assigneeName', label: 'Usta' },
    { key: 'notes', label: 'Montaj notu' },
    { key: 'installedAt', label: 'Montaj tarihi', format: dateText },
    { key: 'teamName', label: 'Montaj ekibi' },
    { key: 'customerApproved', label: 'Müşteri onayı', format: boolText },
  ],
}

/** Boş, null ve tanınmayan alanlar atlanır — eski kayıtlar patlatmaz. */
function detailRows(step: WorkOrderStep): { label: string; value: string }[] {
  const data = step.data ?? {}

  return STEP_DETAILS[step.key]
    .map((field) => {
      const raw = data[field.key]
      const value = field.format
        ? field.format(raw)
        : typeof raw === 'string'
          ? raw.trim()
          : ''

      return { label: field.label, value }
    })
    .filter((row) => row.value.length > 0)
}

/** Teklif adımının kendi verisi yok: onaylı teklif iş emrinde durur. */
function quoteRows(order: WorkOrder): { label: string; value: string }[] {
  const approved = order.quotes.find(
    (quote) => quote.id === order.approvedQuoteId,
  )

  if (!approved) return []

  return [
    {
      label: 'Onaylı teklif',
      value: approved.title || `Teklif #${approved.no}`,
    },
    { label: 'Tutar', value: formatQuoteAmountTr(approved.amount) },
  ]
}

/**
 * Geçilen adımların dökümü. Kaynak `steps[]` — `activity[]` yalnızca mesaj
 * metni tutuyor, girilen alanlar orada yok.
 */
export function ProcessTimeline({ order }: ProcessTimelineProps) {
  const done = order.steps.filter((step) => step.status === 'tamamlandi')

  if (done.length === 0) return null

  return (
    <div className="mt-6 border-t border-border pt-4">
      <h3 className="mb-3 text-sm font-bold tracking-[0.1em] text-muted-foreground uppercase">
        Geçmiş adımlar
      </h3>
      <ol className="space-y-4">
        {done.map((step) => {
          const rows =
            step.key === 'teklif' ? quoteRows(order) : detailRows(step)

          return (
            <li key={step.key} className="relative pl-5">
              <span
                aria-hidden="true"
                className="absolute top-1.5 left-0 size-2 rounded-full bg-status-ok"
              />
              <div className="flex flex-wrap items-baseline gap-x-2">
                <p className="font-semibold">{PROCESS_STEP_LABELS[step.key]}</p>
                {step.savedAt ? (
                  <p className="text-xs text-muted-foreground">
                    {step.savedBy} ·{' '}
                    <span className="mono">
                      {formatDateTimeTr(step.savedAt)}
                    </span>
                  </p>
                ) : null}
              </div>
              {rows.length > 0 ? (
                <dl className="mt-1 space-y-0.5 text-sm">
                  {rows.map((row) => (
                    <div key={row.label} className="flex flex-wrap gap-x-2">
                      <dt className="text-muted-foreground">{row.label}:</dt>
                      <dd className="whitespace-pre-wrap">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">
                  Detay girilmedi.
                </p>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
```

- [ ] **Step 4: Testi çalıştır, yeşil olduğunu gör**

Run: `cd panel.imalathanem.com && npx vitest run src/components/process/ProcessTimeline.test.tsx`
Expected: PASS (5 test). `bg-status-ok` sınıfı temada tanımlı (`ProcessRail` ve `QuoteSection` aynı aileyi kullanıyor); tanımlı değilse `bg-primary` kullan.

- [ ] **Step 5: Sihirbaza bağla**

`WorkOrderStepWizard.tsx` içine import ekle:

```tsx
import { ProcessTimeline } from '@/components/process/ProcessTimeline'
```

Gezinme butonlarını saran `<div className="mt-4 flex flex-wrap items-center gap-2">...</div>` bloğunun hemen ardına, `</section>`'dan önce:

```tsx
      <ProcessTimeline order={order} />
```

- [ ] **Step 6: Sihirbaz testine timeline kontrolü ekle**

`WorkOrderStepWizard.test.tsx` sonuna:

```tsx
it('tamamlanan adımı geçmiş adımlar listesinde gösterir', () => {
  renderWizard()

  expect(screen.getByText('Geçmiş adımlar')).toBeInTheDocument()
  expect(screen.getByText('120x80')).toBeInTheDocument()
})
```

(`ORDER` sabitindeki ölçü adımı `tamamlandi` ve `dimensions: '120x80'`.)

- [ ] **Step 7: Tüm panel testlerini, derlemeyi ve lint'i çalıştır**

Run: `cd panel.imalathanem.com && npx vitest run && npx tsc -b --noEmit && npm run lint`
Expected: PASS / hata yok.

- [ ] **Step 8: Commit**

```bash
cd panel.imalathanem.com
git add src/components/process/ProcessTimeline.tsx src/components/process/ProcessTimeline.test.tsx src/components/work-orders/WorkOrderStepWizard.tsx src/components/work-orders/WorkOrderStepWizard.test.tsx
git commit -m "feat: surec kartina gecilen adimlarin timeline'ini ekle"
```

---

## Kapanış doğrulaması

- [ ] `src/components/process/process-order.test.tsx` dosyasında değişiklik beklenmiyor (`ProcessStepPicker`/`ProcessRail` testleri, bu plandan etkilenmiyor) — tam vitest koşusu doğrular.
- [ ] `cd api.imalathanem.com && npm test` → tümü yeşil
- [ ] `cd panel.imalathanem.com && npx vitest run` → tümü yeşil
- [ ] İki depoda da `git status` temiz
- [ ] Elle duman testi: panel `npm run dev`, bir iş emrinde üretim adımında usta seç + not yaz + kaydet; süreç kartının altında "Geçmiş adımlar" içinde usta ve notun göründüğünü doğrula.
