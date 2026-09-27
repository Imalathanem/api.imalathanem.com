import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { CustomersService } from '../customers/customers.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { StockService } from '../stock/stock.service';
import { UsersService } from '../users/users.service';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';

/**
 * Adim govdesi global ValidationPipe yerine controller icinde :key uzerinden
 * dogrulanir; bu yol servis testlerinin disinda kalir. Rol kontrolu de
 * @Roles ile yapilamadigi icin (gereken rol parametreye bagli) burada.
 */
describe('WorkOrdersController adim dogrulama', () => {
  const organizationId = new ObjectId();
  const workOrderId = new ObjectId();

  const saveStep = jest.fn();
  const toResponse = jest
    .fn()
    .mockReturnValue({ id: workOrderId.toHexString() });

  const ustaId = new ObjectId();
  const soforId = new ObjectId();

  const findByOrganization = jest.fn().mockResolvedValue([
    { _id: ustaId, name: 'Ali Usta', role: 'usta', status: 'active' },
    { _id: soforId, name: 'Veli Şoför', role: 'sofor', status: 'active' },
  ]);
  const createMember = jest.fn();

  const controller = new WorkOrdersController(
    { saveStep, toResponse } as unknown as WorkOrdersService,
    {
      findById: jest.fn().mockResolvedValue({ name: 'Burak' }),
      findByOrganization,
      createMember,
    } as unknown as UsersService,
    {} as CustomersService,
    {} as StockService,
    {} as OrganizationsService,
  );

  const authUser = (role: AuthenticatedUser['role']): AuthenticatedUser => ({
    userId: new ObjectId().toHexString(),
    sessionId: new ObjectId().toHexString(),
    organizationId: organizationId.toHexString(),
    role,
  });

  const id = workOrderId.toHexString();

  beforeEach(() => {
    saveStep.mockReset();
    saveStep.mockResolvedValue({});
  });

  it('teklif adimini bos govdeyle kabul eder', async () => {
    await controller.saveStep(authUser('owner'), id, 'teklif', {});

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ key: 'teklif', data: {} }),
    );
  });

  it('teklif adimina gonderilen fazladan alani reddeder', async () => {
    await expect(
      controller.saveStep(authUser('owner'), id, 'teklif', { amount: 100 }),
    ).rejects.toThrow(BadRequestException);
    expect(saveStep).not.toHaveBeenCalled();
  });

  it('zorunlu alan eksikse 400 doner', async () => {
    await expect(
      controller.saveStep(authUser('owner'), id, 'olcu', { notes: 'not' }),
    ).rejects.toThrow(BadRequestException);
    expect(saveStep).not.toHaveBeenCalled();
  });

  it('DTO disi alani reddeder (forbidNonWhitelisted)', async () => {
    await expect(
      controller.saveStep(authUser('owner'), id, 'olcu', {
        dimensions: '120x80',
        sizinti: 'olmamali',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('gecerli olcu govdesini tarihe cevirip gecirir', async () => {
    await controller.saveStep(authUser('olcu'), id, 'olcu', {
      measuredAt: '2026-03-01',
      dimensions: '  120x80  ',
    });

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        key: 'olcu',
        data: {
          measuredAt: new Date('2026-03-01'),
          dimensions: '120x80',
          lines: [],
          totalAmount: 0,
          notes: null,
        },
      }),
    );
  });

  it('adimin rolu olmayan uyeyi reddeder, sahibi gecirir', async () => {
    await expect(
      controller.saveStep(authUser('sofor'), id, 'olcu', {
        dimensions: '120x80',
      }),
    ).rejects.toThrow(ForbiddenException);

    await controller.saveStep(authUser('owner'), id, 'olcu', {
      dimensions: '120x80',
    });
    expect(saveStep).toHaveBeenCalledTimes(1);
  });

  it('tanimsiz adim anahtarini 404 yapar', async () => {
    await expect(
      controller.saveStep(authUser('owner'), id, 'kaplama', {}),
    ).rejects.toThrow(NotFoundException);
  });

  it('uretim adiminda ustayi cozup adim verisine yazar', async () => {
    await controller.saveStep(authUser('usta'), id, 'imalat', {
      assigneeIds: [ustaId.toHexString()],
      notes: '  kapak profilleri hazir  ',
    });

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        key: 'imalat',
        data: {
          assignees: [{ id: ustaId.toHexString(), name: 'Ali Usta' }],
          assigneeId: ustaId.toHexString(),
          assigneeName: 'Ali Usta',
          notes: 'kapak profilleri hazir',
        },
        fields: { assigneeName: 'Ali Usta' },
      }),
    );
  });

  it('uretim adiminda birden fazla ustayi kaydeder', async () => {
    const ikinciUstaId = new ObjectId();
    findByOrganization.mockResolvedValueOnce([
      { _id: ustaId, name: 'Ali Usta', role: 'usta', status: 'active' },
      { _id: ikinciUstaId, name: 'Ayşe Usta', role: 'usta', status: 'active' },
      { _id: soforId, name: 'Veli Şoför', role: 'sofor', status: 'active' },
    ]);

    await controller.saveStep(authUser('owner'), id, 'imalat', {
      assigneeIds: [ustaId.toHexString(), ikinciUstaId.toHexString()],
    });

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({
          assignees: [
            { id: ustaId.toHexString(), name: 'Ali Usta' },
            { id: ikinciUstaId.toHexString(), name: 'Ayşe Usta' },
          ],
          assigneeId: ustaId.toHexString(),
          assigneeName: 'Ali Usta',
        }),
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
      assigneeIds: [ustaId.toHexString()],
      notes: 'musteri yerinde',
    });

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        key: 'montaj',
        data: {
          assignees: [{ id: ustaId.toHexString(), name: 'Ali Usta' }],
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
        assigneeIds: [soforId.toHexString()],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(saveStep).not.toHaveBeenCalled();
  });

  it('ekipte olmayan kisiyi reddeder', async () => {
    await expect(
      controller.saveStep(authUser('owner'), id, 'imalat', {
        assigneeIds: [new ObjectId().toHexString()],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('atama gonderilmezse bos listeyle kaydeder', async () => {
    await controller.saveStep(authUser('owner'), id, 'imalat', {
      notes: 'not',
    });

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        data: {
          assignees: [],
          assigneeId: null,
          assigneeName: null,
          notes: 'not',
        },
        fields: { assigneeName: null },
      }),
    );
  });

  it('sofor secilmeden sevkiyat adimi kaydedilir', async () => {
    await controller.saveStep(authUser('owner'), id, 'teslimat', {
      notes: 'arac yok',
    });

    expect(saveStep).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        data: {
          driverId: null,
          driverName: null,
          notes: 'arac yok',
        },
      }),
    );
  });

  it('adim govdesinde eski alanlari reddeder', async () => {
    await expect(
      controller.saveStep(authUser('owner'), id, 'teslimat', {
        driverId: soforId.toHexString(),
        address: 'Eski alan',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  describe('step-members ucu', () => {
    it('adimin rolundeki uyeleri ve sahibi doner', async () => {
      findByOrganization.mockResolvedValueOnce([
        { _id: ustaId, name: 'Ali Usta', role: 'usta', status: 'active' },
        { _id: soforId, name: 'Veli Şoför', role: 'sofor', status: 'active' },
        {
          _id: new ObjectId(),
          name: 'Sahip',
          role: 'owner',
          status: 'active',
        },
        {
          _id: new ObjectId(),
          name: 'Pasif Usta',
          role: 'usta',
          status: 'disabled',
        },
      ]);

      const members = await controller.stepMembers(authUser('owner'), 'imalat');

      expect(members.map((member) => member.name)).toEqual([
        'Ali Usta',
        'Sahip',
      ]);
      // Uc { id, name, role } dondurur; panel <option value> id'ye baglar.
      expect(members[0]).toEqual({
        id: ustaId.toHexString(),
        name: 'Ali Usta',
        role: 'usta',
      });
    });

    it('sevkiyat adiminda soforleri doner', async () => {
      const members = await controller.stepMembers(
        authUser('sofor'),
        'teslimat',
      );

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

  describe('step-members olusturma', () => {
    const newUstaId = new ObjectId();

    beforeEach(() => {
      createMember.mockReset();
      createMember.mockResolvedValue({
        _id: newUstaId,
        name: 'Yeni Usta',
        role: 'usta',
      });
    });

    it('uretim adiminda rolü usta olarak sabitler', async () => {
      const member = await controller.createStepMember(
        authUser('usta'),
        'imalat',
        {
          name: 'Yeni Usta',
          email: 'yeni@example.com',
          phone: '05551112233',
          password: 'sifre1234',
        },
      );

      expect(createMember).toHaveBeenCalledWith(
        organizationId,
        expect.objectContaining({
          name: 'Yeni Usta',
          role: 'usta',
        }),
      );
      expect(member).toEqual({
        id: newUstaId.toHexString(),
        name: 'Yeni Usta',
        role: 'usta',
      });
    });

    it('sevkiyat adiminda rolü sofor olarak sabitler', async () => {
      createMember.mockResolvedValueOnce({
        _id: new ObjectId(),
        name: 'Yeni Şoför',
        role: 'sofor',
      });

      await controller.createStepMember(authUser('sofor'), 'teslimat', {
        name: 'Yeni Şoför',
        email: 'sofor@example.com',
        phone: '05551112233',
        password: 'sifre1234',
      });

      expect(createMember).toHaveBeenCalledWith(
        organizationId,
        expect.objectContaining({ role: 'sofor' }),
      );
    });

    it('olcu adiminda uye eklemeyi reddeder', async () => {
      await expect(
        controller.createStepMember(authUser('owner'), 'olcu', {
          name: 'Yeni',
          email: 'yeni@example.com',
          phone: '05551112233',
          password: 'sifre1234',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(createMember).not.toHaveBeenCalled();
    });

    it('adimin rolu olmayan uyeye uye ekletmez', async () => {
      await expect(
        controller.createStepMember(authUser('sofor'), 'imalat', {
          name: 'Yeni Usta',
          email: 'yeni@example.com',
          phone: '05551112233',
          password: 'sifre1234',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
