import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, tx } from "../db.js";
import { requireUser } from "../auth.js";

const idParam = z.object({ id: z.string().uuid() });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const createBody = z.object({
  name: z.string().trim().min(1).max(200),
  price: z.number().min(0).max(1e10).default(0),
  category: z.string().min(1).max(40).default("Other"),
  priority: z.number().int().min(1).max(5).default(3),
  emoji: z.string().min(1).max(16).default("✨"),
  target_date: date.nullable().optional(),
  url: z.string().max(2000).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
});
const patchBody = createBody
  .partial()
  .extend({ status: z.enum(["active", "purchased", "archived"]).optional() });
const priceBody = z.object({ price: z.number().min(0).max(1e10) });

export async function wishlistRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireUser);

  app.get("/api/wishlist", async (req) => {
    const { status } = (req.query ?? {}) as { status?: string };
    const where =
      status && ["active", "purchased", "archived"].includes(status) ? "and status = $2" : "";
    const args = where ? [req.userId, status] : [req.userId];
    return (
      await pool.query(
        `select * from wishlist_items where user_id = $1 ${where} order by priority desc, created_at desc`,
        args,
      )
    ).rows;
  });

  app.post("/api/wishlist", async (req, reply) => {
    const body = createBody.safeParse(req.body);
    if (!body.success)
      return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid item" });
    const d = body.data;
    const r = await pool.query(
      `insert into wishlist_items (user_id, name, price, category, priority, emoji, target_date, url, notes)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [
        req.userId,
        d.name,
        d.price,
        d.category,
        d.priority,
        d.emoji,
        d.target_date ?? null,
        d.url ?? null,
        d.notes ?? null,
      ],
    );
    return reply.code(201).send(r.rows[0]);
  });

  app.get("/api/wishlist/:id", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "Invalid id" });
    const r = await pool.query("select * from wishlist_items where id = $1 and user_id = $2", [
      p.data.id,
      req.userId,
    ]);
    return r.rows[0] ?? reply.code(404).send({ error: "Item not found" });
  });

  app.patch("/api/wishlist/:id", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    const body = patchBody.safeParse(req.body);
    if (!p.success || !body.success) return reply.code(400).send({ error: "Invalid item" });
    const entries = Object.entries(body.data).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return reply.code(400).send({ error: "Nothing to update" });
    const sets = entries.map(([k], i) => `${k} = $${i + 3}`).join(", ");
    const r = await pool.query(
      `update wishlist_items set ${sets} where id = $1 and user_id = $2 returning *`,
      [p.data.id, req.userId, ...entries.map(([, v]) => v)],
    );
    return r.rows[0] ?? reply.code(404).send({ error: "Item not found" });
  });

  app.delete("/api/wishlist/:id", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "Invalid id" });
    const r = await pool.query("delete from wishlist_items where id = $1 and user_id = $2", [
      p.data.id,
      req.userId,
    ]);
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: "Item not found" });
  });

  app.get("/api/wishlist/:id/price-history", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "Invalid id" });
    return (
      await pool.query(
        `select h.* from price_history h join wishlist_items w on w.id = h.wishlist_item_id
       where h.wishlist_item_id = $1 and w.user_id = $2 order by h.recorded_at asc`,
        [p.data.id, req.userId],
      )
    ).rows;
  });

  // Recording a new price also becomes the item's current price.
  app.post("/api/wishlist/:id/price", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    const body = priceBody.safeParse(req.body);
    if (!p.success || !body.success) return reply.code(400).send({ error: "Enter a valid price" });
    const item = await tx(async (c) => {
      const r = await c.query(
        "update wishlist_items set price = $3 where id = $1 and user_id = $2 returning *",
        [p.data.id, req.userId, body.data.price],
      );
      if (!r.rows[0]) return null;
      await c.query("insert into price_history (wishlist_item_id, price) values ($1, $2)", [
        p.data.id,
        body.data.price,
      ]);
      return r.rows[0];
    });
    return item ?? reply.code(404).send({ error: "Item not found" });
  });

  app.post("/api/wishlist/:id/purchase", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "Invalid id" });
    const item = await tx(async (c) => {
      const r = await c.query(
        "update wishlist_items set status = 'purchased' where id = $1 and user_id = $2 returning *",
        [p.data.id, req.userId],
      );
      if (!r.rows[0]) return null;
      await c.query(
        "update cycle_allocations set status = 'purchased', purchased_at = now() where wishlist_item_id = $1 and status = 'allocated'",
        [p.data.id],
      );
      return r.rows[0];
    });
    return item ?? reply.code(404).send({ error: "Item not found" });
  });
}
