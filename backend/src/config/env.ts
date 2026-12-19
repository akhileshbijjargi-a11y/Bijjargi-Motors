import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "8h",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  allowNegativeInventory: process.env.ALLOW_NEGATIVE_INVENTORY === "true",
  // Max login attempts per IP per 15 minutes. Raised in the test environment.
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? 10),
  // Set when running behind a reverse proxy / load balancer so req.ip (used by
  // the login rate limiter) is the real client address, not the proxy's.
  trustProxy: process.env.TRUST_PROXY === "true",
};
