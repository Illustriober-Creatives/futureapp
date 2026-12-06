import type { FastifyInstance } from "fastify";
import { hash, verify } from "@node-rs/argon2";
import { z } from "zod";
import { pool, tx } from "../db.js";
import { config } from "../config.js";
import { clearSession, requireUser, setSession } from "../auth.js";

const creds = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
});
const signup = creds.extend({ display_name: z.string().trim().min(1).max(80).optional() });

// A real hash to verify against when the email is unknown, so both failures take equally long.
const DUMMY = await hash("timing-equalizer-not-a-real-password");

export async function authRoutes(app: FastifyInstance) {
  const limit = { config: { rateLimit: { max: config.authRateLimit, timeWindow: "1 minute" } } };

  app.post("/api/auth/signup", limit, async (req, reply) => {
    const body = signup.safeParse(req.body);
    if (!body.success)
      return reply
        .code(400)
        .send({ error: "Enter a valid email and a password of at least 8 characters" });
    const { email, password, display_name } = body.data;
    const passwordHash = await hash(password);
    try {
      const user = await tx(async (c) => {
        const u = (
          await c.query(
            "insert into users (email, password_hash) values ($1, $2) returning id, email",
            [email, passwordHash],
          )
        ).rows[0];
        await c.query("insert into profiles (user_id, display_name) values ($1, $2)", [
          u.id,
          display_name ?? email.split("@")[0],
        ]);
        return u;
      });
      setSession(reply, user.id);
      return reply.code(201).send({ user });
    } catch (e) {
      if ((e as { code?: string }).code === "23505")
        return reply.code(409).send({ error: "An account with this email already exists" });
      throw e;
    }
  });

  app.post("/api/auth/login", limit, async (req, reply) => {
    const body = creds.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Enter your email and password" });
    const { email, password } = body.data;
    const row = (
      await pool.query(
        "select id, email, password_hash from users where lower(email) = lower($1)",
        [email],
      )
    ).rows[0];
    const ok = await verify(row?.password_hash ?? DUMMY, password).catch(() => false);
    if (!row || !ok) return reply.code(401).send({ error: "Wrong email or password" });
    setSession(reply, row.id);
    return { user: { id: row.id, email: row.email } };
  });

  app.post("/api/auth/logout", async (_req, reply) => {
    clearSession(reply);
    return { ok: true };
  });

  app.get("/api/auth/me", { preHandler: requireUser }, async (req, reply) => {
    const u = (await pool.query("select id, email from users where id = $1", [req.userId])).rows[0];
    if (!u) {
      clearSession(reply);
      return reply.code(401).send({ error: "Account not found" });
    }
    return { user: u };
  });
}
