import { expandPermissions, Permission } from '../common/access/permissions';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CustomersController } from '../customers/customers.controller';
import { ReportsController } from '../reports/reports.controller';
import { UserRole } from '../users/types/user.types';
import { WorkOrdersController } from '../work-orders/work-orders.controller';
import { RolesGuard } from './guards/roles.guard';

/**
 * Hassas uclarin rol kisitlari. Mali ozet ve hesap acma yetkisi
 * usta/sofor rolune sizmasin diye metadata gercek guard'dan gecirilir.
 */
describe('Rol erisimi', () => {
  const guard = new RolesGuard(new Reflector());

  const contextFor = (
    controller: object,
    handler: (...args: never[]) => unknown,
    role: UserRole,
    permissions?: Permission[],
  ): ExecutionContext =>
    ({
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { userId: 'u', organizationId: 'o', role, permissions },
        }),
      }),
    }) as unknown as ExecutionContext;

  const allowed = (
    controller: object,
    handler: (...args: never[]) => unknown,
    role: UserRole,
    permissions?: Permission[],
  ): boolean => {
    try {
      return guard.canActivate(
        contextFor(controller, handler, role, permissions),
      );
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return false;
      }
      throw error;
    }
  };

  describe('GET /reports/summary', () => {
    const handler = ReportsController.prototype.summary;

    it.each<UserRole>(['owner', 'teklif'])('%s gorebilir', (role) => {
      expect(allowed(ReportsController, handler, role)).toBe(true);
    });

    it.each<UserRole>(['usta', 'sofor'])('%s goremez', (role) => {
      expect(allowed(ReportsController, handler, role)).toBe(false);
    });
  });

  describe('cari okuma uclari (bakiye iceren)', () => {
    const handlers = {
      list: CustomersController.prototype.list,
      stats: CustomersController.prototype.stats,
      getById: CustomersController.prototype.getById,
    };

    it.each(Object.entries(handlers))('%s owner ve teklife acik', (_n, h) => {
      expect(allowed(CustomersController, h, 'owner')).toBe(true);
      expect(allowed(CustomersController, h, 'teklif')).toBe(true);
    });

    it.each(Object.entries(handlers))('%s usta ve sofore kapali', (_n, h) => {
      expect(allowed(CustomersController, h, 'usta')).toBe(false);
      expect(allowed(CustomersController, h, 'sofor')).toBe(false);
    });
  });

  describe('GET /reports/operations', () => {
    it.each<UserRole>(['owner', 'teklif', 'usta', 'sofor'])(
      '%s gorebilir',
      (role) => {
        expect(
          allowed(
            ReportsController,
            ReportsController.prototype.operations,
            role,
          ),
        ).toBe(true);
      },
    );
  });

  describe('POST /work-orders/step-members/:key', () => {
    const handler = WorkOrdersController.prototype.createStepMember;

    it('owner uye acabilir', () => {
      expect(allowed(WorkOrdersController, handler, 'owner')).toBe(true);
    });

    it.each<UserRole>(['teklif', 'usta', 'sofor'])('%s uye acamaz', (role) => {
      expect(allowed(WorkOrdersController, handler, role)).toBe(false);
    });
  });

  it('checks custom read and write permissions independently', () => {
    const read = expandPermissions(['work.read']);
    expect(
      allowed(
        WorkOrdersController,
        WorkOrdersController.prototype.list,
        'custom',
        read,
      ),
    ).toBe(true);
    expect(
      allowed(
        WorkOrdersController,
        WorkOrdersController.prototype.create,
        'custom',
        read,
      ),
    ).toBe(false);
    expect(
      allowed(
        WorkOrdersController,
        WorkOrdersController.prototype.create,
        'custom',
        expandPermissions(['work.write']),
      ),
    ).toBe(true);
    expect(
      allowed(
        WorkOrdersController,
        WorkOrdersController.prototype.createStepMember,
        'custom',
        expandPermissions(['work.write']),
      ),
    ).toBe(false);
  });

  it('requires both modules for the operations report', () => {
    const handler = ReportsController.prototype.operations;
    expect(allowed(ReportsController, handler, 'custom', ['work.read'])).toBe(
      false,
    );
    expect(
      allowed(ReportsController, handler, 'custom', [
        'work.read',
        'stock.read',
      ]),
    ).toBe(true);
  });

  it('requires quote visibility to save the quote step without granting quote editing', () => {
    expect(expandPermissions(['step.teklif'])).toEqual([
      'work.read',
      'quote.read',
      'step.teklif',
    ]);
  });
});
