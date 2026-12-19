import http from "node:http";
import type { Express } from "express";
import request from "supertest";
import { createApp } from "../../src/app.js";

export const app = createApp();

// One long-lived server per test file. Using `request(app)` directly makes
// supertest bind a fresh ephemeral port for every call; when a port is recycled
// while a stale keep-alive socket to it is still pooled, the next request fails
// with a spurious "socket hang up". A persistent server avoids that entirely.
async function listen(application: Express): Promise<http.Server> {
  const server = http.createServer(application);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  return server;
}

const defaultServer = await listen(app);

/** supertest client bound to the shared app server. */
export const client = () => request(defaultServer);

/** supertest client for a separately-constructed app (e.g. with different env). */
export async function serve(application: Express) {
  return request(await listen(application));
}

// Credentials created by prisma/seed.ts.
export const USERS = {
  admin: { email: "admin@dealership.local", password: "Admin@12345" },
  management: { email: "manager@dealership.local", password: "Demo@12345" },
  partsManager: { email: "parts.manager@dealership.local", password: "Demo@12345" },
  partsExec: { email: "parts.exec1@dealership.local", password: "Demo@12345" },
  stockyard: { email: "stockyard.manager@dealership.local", password: "Demo@12345" },
  sales: { email: "sales.manager@dealership.local", password: "Demo@12345" },
  auditor: { email: "auditor@dealership.local", password: "Demo@12345" },
} as const;

export type UserKey = keyof typeof USERS;

const tokenCache = new Map<UserKey, string>();

// The login endpoint is rate limited (10 / 15 min per IP), so each test file
// logs a given user in at most once.
export async function tokenFor(user: UserKey): Promise<string> {
  const cached = tokenCache.get(user);
  if (cached) return cached;
  const res = await client().post("/api/auth/login").send(USERS[user]);
  if (res.status !== 200) {
    throw new Error(`Login failed for ${user}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  tokenCache.set(user, res.body.data.token);
  return res.body.data.token;
}

// Authenticated request helpers for one user.
export async function as(user: UserKey) {
  const bearer = `Bearer ${await tokenFor(user)}`;
  return {
    get: (url: string) => client().get(url).set("Authorization", bearer),
    post: (url: string, body: object = {}) => client().post(url).set("Authorization", bearer).send(body),
    patch: (url: string, body: object = {}) => client().patch(url).set("Authorization", bearer).send(body),
    delete: (url: string) => client().delete(url).set("Authorization", bearer),
    upload: (url: string, filename: string, content: string) =>
      client()
        .post(url)
        .set("Authorization", bearer)
        .attach("file", Buffer.from(content), { filename, contentType: "text/csv" }),
  };
}

// Short unique suffix so repeated runs / multiple tests never collide on
// unique columns (part numbers, VINs).
let counter = 0;
export function uid(prefix = "T"): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36).toUpperCase()}${counter}`;
}
