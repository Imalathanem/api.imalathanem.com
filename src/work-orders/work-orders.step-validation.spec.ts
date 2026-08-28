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

  const authUser = (role: AuthenticatedUser['role']): AuthenticatedUser => ({
    userId: new ObjectId().toHexString(),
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
});
