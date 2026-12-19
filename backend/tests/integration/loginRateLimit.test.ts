import { afterEach, describe, expect, it, vi } from "vitest";
import { serve } from "../helpers/http.js";

// config/env.ts reads process.env when first imported, so each test sets the
// environment it needs and then loads a fresh copy of the app.
async function freshApp(env: Record<string, string>) {
  vi.resetModules();
  Object.assign(process.env, env);
  const { createApp } = await import("../../src/app.js");
  return serve(createApp());
}

afterEach(() => {
  delete process.env.TRUST_PROXY;
});

const wrongLogin = (app: Awaited<ReturnType<typeof freshApp>>, ip?: string) => {
  const req = app.post("/api/auth/login");
  if (ip) req.set("X-Forwarded-For", ip);
  return req.send({ email: "admin@dealership.local", password: "wrong" });
};

describe("login rate limiting", () => {
  it("returns 429 TOO_MANY_ATTEMPTS once the per-IP limit is exceeded", async () => {
    const app = await freshApp({ LOGIN_RATE_LIMIT: "3" });

    for (let i = 0; i < 3; i++) expect((await wrongLogin(app)).status).toBe(401);

    const blocked = await wrongLogin(app);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("with TRUST_PROXY, each real client behind the proxy gets its own budget", async () => {
    const app = await freshApp({ LOGIN_RATE_LIMIT: "2", TRUST_PROXY: "true" });

    expect((await wrongLogin(app, "10.0.0.1")).status).toBe(401);
    expect((await wrongLogin(app, "10.0.0.1")).status).toBe(401);
    expect((await wrongLogin(app, "10.0.0.1")).status).toBe(429);

    // A different client is unaffected by the first one being locked out.
    expect((await wrongLogin(app, "10.0.0.2")).status).toBe(401);
  });

  it("without TRUST_PROXY the forwarded header is ignored, so a client cannot dodge the limit by spoofing it", async () => {
    const app = await freshApp({ LOGIN_RATE_LIMIT: "2" });

    expect((await wrongLogin(app, "10.0.0.1")).status).toBe(401);
    expect((await wrongLogin(app, "10.0.0.2")).status).toBe(401);
    expect((await wrongLogin(app, "10.0.0.3")).status).toBe(429);
  });
});
