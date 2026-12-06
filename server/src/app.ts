import Fastify from "fastify";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { config } from "./config.js";
import { pool } from "./db.js";
import { authRoutes } from "./routes/auth.js";
import { profileRoutes } from "./routes/profile.js";
import { budgetRoutes } from "./routes/budget.js";
import { wishlistRoutes } from "./routes/wishlist.js";
import { cycleRoutes } from "./routes/cycles.js";

export async function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    trustProxy: "127.0.0.1",
    bodyLimit: 1_000_000,
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    reply.code(status).send({ error: status >= 500 ? "Something went wrong" : err.message });
  });

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(multipart);

  const uploads = resolve(config.uploadDir);
  await mkdir(uploads, { recursive: true });
  await app.register(fastifyStatic, {
    root: uploads,
    prefix: "/uploads/",
    decorateReply: false,
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
  });

  app.get("/api/health", async () => {
    await pool.query("select 1");
    return { ok: true };
  });

  await app.register(authRoutes);
  await app.register(profileRoutes);
  await app.register(budgetRoutes);
  await app.register(wishlistRoutes);
  await app.register(cycleRoutes);

  return app;
}
