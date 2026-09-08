import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { parsePagination, paginated } from "../../lib/pagination.js";

export const usersRouter = Router();
usersRouter.use(requireAuth, requirePermission("admin:users"));

const userSelect = {
  id: true,
  email: true,
  name: true,
  roleId: true,
  dealershipId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { name: true } },
} as const;

usersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const [items, total] = await Promise.all([
      prisma.user.findMany({ select: userSelect, orderBy: { createdAt: "desc" }, skip: page.skip, take: page.take }),
      prisma.user.count(),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
  roleId: z.string().min(1),
  dealershipId: z.string().min(1).optional(),
});

usersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const input = createUserSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        roleId: input.roleId,
        dealershipId: input.dealershipId,
        passwordHash,
      },
      select: userSelect,
    });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "User",
      entityId: user.id,
      newValue: user,
    });
    res.status(201).json({ success: true, data: user, message: "User created successfully" });
  }),
);

const updateUserSchema = z.object({
  name: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

usersRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const input = updateUserSchema.parse(req.body);
    const before = await prisma.user.findUnique({ where: { id: req.params.id }, select: userSelect });
    if (!before) throw Errors.notFound("User");

    const data: Record<string, unknown> = {
      name: input.name,
      roleId: input.roleId,
      isActive: input.isActive,
    };
    if (input.password) data.passwordHash = await bcrypt.hash(input.password, 12);

    const user = await prisma.user.update({ where: { id: req.params.id }, data, select: userSelect });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "User",
      entityId: user.id,
      oldValue: before,
      newValue: user,
    });
    res.json({ success: true, data: user, message: "User updated successfully" });
  }),
);
