import { ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { FilesService } from './files.service';

function makeService(): FilesService {
  return new FilesService({} as DatabaseService, {} as StorageService);
}

describe('FilesService anahtar', () => {
  const organizationId = new ObjectId();
  const ownerId = new ObjectId();

  it('amacsiz anahtari eski bicimde tutar ve okur', () => {
    const service = makeService();
    const key = service.buildKey(
      organizationId,
      'work_order',
      ownerId,
      'teklif.pdf',
    );

    const parsed = service.parseKey(key);

    expect(key.split('/')).toHaveLength(4);
    expect(parsed.purpose).toBeNull();
    expect(parsed.ownerEntity).toBe('work_order');
    expect(parsed.organizationId).toBe(organizationId.toHexString());
    expect(parsed.ownerId).toBe(ownerId.toHexString());
    expect(parsed.fileName).toMatch(/teklif\.pdf$/);
  });

  it('olcu amacini anahtara yazar ve onayda geri okur', () => {
    const service = makeService();
    const key = service.buildKey(
      organizationId,
      'work_order',
      ownerId,
      'kroki.jpg',
      'olcu',
    );

    const parsed = service.parseKey(key);

    expect(key.split('/')).toHaveLength(5);
    expect(key.split('/')[3]).toBe('olcu');
    expect(parsed.purpose).toBe('olcu');
    expect(parsed.fileName).toMatch(/kroki\.jpg$/);
  });

  it('eski amacsiz anahtari kirmadan okur', () => {
    const service = makeService();
    const key = `${organizationId.toHexString()}/work_order/${ownerId.toHexString()}/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-plan.pdf`;

    expect(service.parseKey(key).purpose).toBeNull();
    expect(service.parseKey(key).fileName).toBe(
      'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-plan.pdf',
    );
  });
});
