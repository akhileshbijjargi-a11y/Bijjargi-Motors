import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { PERMISSIONS } from "../../lib/permissions.js";

export const rolesRouter = Router();
rolesRouter.use(requireAuth, requirePermission("admin:roles"));

rolesRouter.get(
  "/permissions",
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: PERMISSIONS });
  }),
);

rolesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const roles = await prisma.role.findMany({
      include: { permissions: true, _count: { select: { users: true } } },
      orderBy: { name: "asc" },
    });
    res.json({
      success: true,
      data: roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        userCount: r._count.users,
        permissions: r.permissions.map((p) => p.permission),
      })),
    });
  }),
);

const permissionEnum = z.enum(PERMISSIONS as unknown as [string, ...string[]]);

const createRoleSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  permissions: z.array(permissionEnum).default([]),
});

rolesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = createRoleSchema.parse(req.body);
    const role = await prisma.role.create({
      data: {
        name: input.name,
        description: input.description,
        isSystem: false,
        permissions: { create: input.permissions.map((permission) => ({ permission })) },
      },
      include: { permissions: true },
    });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "Role",
      entityId: role.id,
      newValue: { name: role.name, permissions: input.permissions },
    });
    res.status(201).json({ success: true, data: role, message: "Role created successfully" });
  }),
);

const updateRoleSchema = z.object({
  description: z.string().optional(),
  permissions: z.array(permissionEnum).optional(),
});

rolesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const input = updateRoleSchema.parse(req.body);
    const role = await prisma.role.findUnique({ where: { id: req.params.id }, include: { permissions: true } });
    if (!role) throw Errors.notFound("Role");

    const before = { description: role.description, permissions: role.permissions.map((p) => p.permission) };

    await prisma.$transaction(async (tx) => {
      if (input.permissions) {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        await tx.rolePermission.createMany({
          data: input.permissions.map((permission) => ({ roleId: role.id, permission })),
        });
      }
      if (input.description !== undefined) {
        await tx.role.update({ where: { id: role.id }, data: { description: input.description } });
      }
    });

    const updated = await prisma.role.findUniqueOrThrow({ where: { id: role.id }, include: { permissions: true } });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "Role",
      entityId: role.id,
      oldValue: before,
      newValue: { description: updated.description, permissions: updated.permissions.map((p) => p.permission) },
    });
    res.json({ success: true, data: updated, message: "Role updated successfully" });
  }),
);

rolesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const role = await prisma.role.findUnique({ where: { id: req.params.id } });
    if (!role) throw Errors.notFound("Role");
    if (role.isSystem) throw Errors.badRequest("System roles cannot be deleted", "SYSTEM_ROLE");

    const userCount = await prisma.user.count({ where: { roleId: role.id } });
    if (userCount > 0) throw Errors.conflict("Role is still assigned to users and cannot be deleted");

    await prisma.role.delete({ where: { id: role.id } });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "DELETE",
      entity: "Role",
      entityId: role.id,
      oldValue: role,
    });
    res.json({ success: true, data: null, message: "Role deleted successfully" });
  }),
);
