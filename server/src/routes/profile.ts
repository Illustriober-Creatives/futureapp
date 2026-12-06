import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { pool } from "../db.js";
import { requireUser } from "../auth.js";
import { config } from "../config.js";

const nullable = <T extends z.ZodTypeAny>(s: T) => s.nullable().optional();

const profileBody = z.object({
  display_name: nullable(z.string().trim().max(80)),
  avatar_url: nullable(z.string().max(500)),
  date_of_birth: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")])
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  mbti_type: nullable(z.string().max(4)),
  hobbies: nullable(z.array(z.string().max(40)).max(30)),
  favorite_food: nullable(z.string().max(120)),
  favorite_music: nullable(z.string().max(120)),
  favorite_color: nullable(z.string().max(40)),
  city: nullable(z.string().max(120)),
  bio: nullable(z.string().max(500)),
  monthly_income: nullable(z.number().min(0).max(1e10)),
  currency: nullable(z.string().max(8)),
});

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export async function profileRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireUser);

  app.get("/api/profile", async (req) => {
    const r = await pool.query("select * from profiles where user_id = $1", [req.userId]);
    return r.rows[0] ?? null;
  });

  app.put("/api/profile", async (req, reply) => {
    const body = profileBody.safeParse(req.body);
    if (!body.success)
      return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid profile" });
    const entries = Object.entries(body.data).filter(([, v]) => v !== undefined);
    if (entries.length === 0)
      return (
        (await pool.query("select * from profiles where user_id = $1", [req.userId])).rows[0] ??
        null
      );
    const cols = entries.map(([k]) => k);
    const vals = entries.map(([k, v]) => (k === "hobbies" ? JSON.stringify(v) : v));
    const placeholders = cols.map((_, i) => `$${i + 2}`);
    const sets = cols.map((c) => `${c} = excluded.${c}`);
    const r = await pool.query(
      `insert into profiles (user_id, ${cols.join(", ")}) values ($1, ${placeholders.join(", ")})
       on conflict (user_id) do update set ${sets.join(", ")} returning *`,
      [req.userId, ...vals],
    );
    return r.rows[0];
  });

  app.post("/api/profile/avatar", async (req, reply) => {
    const file = await req.file({ limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
    if (!file) return reply.code(400).send({ error: "No file uploaded" });
    const ext = IMAGE_EXT[file.mimetype];
    if (!ext) return reply.code(415).send({ error: "Use a PNG, JPEG, WebP or GIF image" });
    const buf = await file.toBuffer();
    if (file.file.truncated) return reply.code(413).send({ error: "Image must be under 2 MB" });
    const dir = join(config.uploadDir, "avatars");
    await mkdir(dir, { recursive: true });
    const name = `${req.userId}-${randomUUID()}.${ext}`;
    await writeFile(join(dir, name), buf);
    const avatar_url = `/uploads/avatars/${name}`;
    await pool.query(
      "insert into profiles (user_id, avatar_url) values ($1, $2) on conflict (user_id) do update set avatar_url = excluded.avatar_url",
      [req.userId, avatar_url],
    );
    return { avatar_url };
  });
}
