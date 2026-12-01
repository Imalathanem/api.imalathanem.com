import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { OrganizationsService } from './organizations.service';
import {
  isBillingComplete,
  OrganizationBilling,
} from './types/organization.types';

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
    await expect(
      service.updateBilling(new ObjectId(), billing),
    ).rejects.toThrow('Firma bulunamadı');
  });
});
