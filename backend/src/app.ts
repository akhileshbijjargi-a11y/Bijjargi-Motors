import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

import { authRouter } from "./modules/auth/auth.routes.js";
import { usersRouter } from "./modules/admin/users.routes.js";
import { rolesRouter } from "./modules/admin/roles.routes.js";
import { settingsRouter } from "./modules/admin/settings.routes.js";
import { auditLogsRouter } from "./modules/admin/auditLogs.routes.js";

import { vehicleModelsRouter } from "./modules/vehicles/models.routes.js";
import { locationsRouter } from "./modules/vehicles/locations.routes.js";
import { vehicleStatusOptionsRouter } from "./modules/vehicles/statusOptions.routes.js";
import { verificationRouter } from "./modules/vehicles/verification.routes.js";
import { movementsRouter } from "./modules/vehicles/movements.routes.js";
import { vehiclesRouter } from "./modules/vehicles/vehicles.routes.js";

import { vehicleReconciliationRouter } from "./modules/reconciliation/vehicleReconciliation.routes.js";
import { partsReconciliationRouter } from "./modules/reconciliation/partsReconciliation.routes.js";
import { exceptionsRouter } from "./modules/reconciliation/exceptions.routes.js";

import { partCategoriesRouter } from "./modules/parts/categories.routes.js";
import { receiptsRouter } from "./modules/parts/receipts.routes.js";
import { issuesRouter } from "./modules/parts/issues.routes.js";
import { returnsRouter } from "./modules/parts/returns.routes.js";
import { adjustmentsRouter } from "./modules/parts/adjustments.routes.js";
import { countsRouter } from "./modules/parts/counts.routes.js";
import { partsRouter } from "./modules/parts/parts.routes.js";

import { importsRouter } from "./modules/imports/imports.routes.js";

import { reportsRouter } from "./modules/reports/reports.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { searchRouter } from "./modules/search/search.routes.js";

export function createApp() {
  const app = express();

  if (env.trustProxy) app.set("trust proxy", 1);

  app.use(helmet());
  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json({ limit: "10mb" }));

  app.get("/api/health", (_req, res) => res.json({ success: true, data: { status: "ok" } }));

  app.use("/api/auth", authRouter);
  app.use("/api/admin/users", usersRouter);
  app.use("/api/admin/roles", rolesRouter);
  app.use("/api/admin/settings", settingsRouter);
  app.use("/api/admin/audit-logs", auditLogsRouter);

  // Specific vehicle sub-resources must be mounted before the generic
  // "/api/vehicles/:id" router below, or "/models" etc. would be parsed as
  // an :id segment.
  app.use("/api/vehicles/models", vehicleModelsRouter);
  app.use("/api/vehicles/locations", locationsRouter);
  app.use("/api/vehicles/status-options", vehicleStatusOptionsRouter);
  app.use("/api/vehicles/verification-sessions", verificationRouter);
  app.use("/api", movementsRouter);
  app.use("/api/vehicles", vehiclesRouter);

  app.use("/api/reconciliation/vehicles", vehicleReconciliationRouter);
  app.use("/api/reconciliation/parts", partsReconciliationRouter);
  app.use("/api/reconciliation/exceptions", exceptionsRouter);

  // As with vehicles, specific parts sub-resources are mounted before the
  // generic "/api/parts/:id" router.
  app.use("/api/parts/categories", partCategoriesRouter);
  app.use("/api/parts/receipts", receiptsRouter);
  app.use("/api/parts/issues", issuesRouter);
  app.use("/api/parts/returns", returnsRouter);
  app.use("/api/parts/adjustments", adjustmentsRouter);
  app.use("/api/parts/counts", countsRouter);
  app.use("/api/parts", partsRouter);

  app.use("/api/imports", importsRouter);

  app.use("/api/reports", reportsRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/search", searchRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
