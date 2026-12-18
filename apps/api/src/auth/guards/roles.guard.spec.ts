import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { UserRole } from '../../generated/prisma/enums.js';
import { Roles } from '../decorators/roles.decorator.js';
import { RolesGuard } from './roles.guard.js';

class OpenController {
  open() {}
}

@Roles(UserRole.PORTAL_ADMIN)
class ClassOnlyController {
  inherited() {}
}

@Roles(UserRole.PORTAL_ADMIN)
class OverridingController {
  @Roles(UserRole.SUPER_ADMIN)
  overridden() {}
}

function contextFor(
  controller: new () => object,
  method: string,
  session?: { role?: UserRole },
): ExecutionContext {
  const handler = (controller.prototype as Record<string, () => void>)[method];
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ session }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows any signed-in user when there is no @Roles metadata', () => {
    const ctx = contextFor(OpenController, 'open', { role: UserRole.PATIENT });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows a user whose role is listed on the class', () => {
    const ctx = contextFor(ClassOnlyController, 'inherited', {
      role: UserRole.PORTAL_ADMIN,
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('throws 403 forbidden-role for a role that is not listed', () => {
    const ctx = contextFor(ClassOnlyController, 'inherited', {
      role: UserRole.PROVIDER,
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    try {
      guard.canActivate(ctx);
    } catch (e) {
      expect((e as ForbiddenException).getResponse()).toEqual({
        type: 'forbidden-role',
      });
    }
  });

  it('lets method metadata override class metadata', () => {
    const superAdmin = contextFor(OverridingController, 'overridden', {
      role: UserRole.SUPER_ADMIN,
    });
    const classRole = contextFor(OverridingController, 'overridden', {
      role: UserRole.PORTAL_ADMIN,
    });

    expect(guard.canActivate(superAdmin)).toBe(true);
    expect(() => guard.canActivate(classRole)).toThrow(ForbiddenException);
  });

  it('denies when the session has no role', () => {
    const ctx = contextFor(ClassOnlyController, 'inherited', {});

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('denies when there is no session at all', () => {
    const ctx = contextFor(ClassOnlyController, 'inherited');

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
