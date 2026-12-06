import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, tx } from "../db.js";
import { requireUser } from "../auth.js";

const money = z.number().min(0).max(1e10);
const budgetBody = z.object({
  salary: money.optional(),
  rent: money.optional(),
  bills: money.optional(),
  subscriptions: money.optional(),
  payday_day: z.number().int().min(1).max(31).nullable().optional(),
});
const expensesBody = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(120),
      amount: money,
      frequency: z.string().max(20).default("monthly"),
      is_savings: z.boolean().default(false),
    }),
  )
  .max(200);
const categoryBody = z
  .array(
    z.object({ category: z.string().min(1).max(40), monthly_limit: z.number().min(0).max(1e10) }),
  )
  .max(50);

export async function budgetRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireUser);

  app.get(
    "/api/budget",
    async (req) =>
      (await pool.query("select * from budgets where user_id = $1", [req.userId])).rows[0] ?? null,
  );

  app.put("/api/budget", async (req, reply) => {
    const body = budgetBody.safeParse(req.body);
    if (!body.success)
      return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid budget" });
    const entries = Object.entries(body.data).filter(([, v]) => v !== undefined);
    const cols = entries.map(([k]) => k);
    const r = await pool.query(
      `insert into budgets (user_id${cols.map((c) => `, ${c}`).join("")}) values ($1${cols.map((_, i) => `, $${i + 2}`).join("")})
       on conflict (user_id) do update set ${cols.length ? cols.map((c) => `${c} = excluded.${c}`).join(", ") : "user_id = excluded.user_id"} returning *`,
      [req.userId, ...entries.map(([, v]) => v)],
    );
    return r.rows[0];
  });

  app.get(
    "/api/expenses",
    async (req) =>
      (
        await pool.query("select * from fixed_expenses where user_id = $1 order by created_at", [
          req.userId,
        ])
      ).rows,
  );

  // The Expenses screen edits the whole list at once, so the API replaces it as one unit.
  app.put("/api/expenses", async (req, reply) => {
    const body = expensesBody.safeParse(req.body);
    if (!body.success)
      return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid expenses" });
    return tx(async (c) => {
      await c.query("delete from fixed_expenses where user_id = $1", [req.userId]);
      for (const e of body.data) {
        await c.query(
          "insert into fixed_expenses (user_id, name, amount, frequency, is_savings, created_at) values ($1, $2, $3, $4, $5, clock_timestamp())",
          [req.userId, e.name, e.amount, e.frequency, e.is_savings],
        );
      }
      return (
        await c.query("select * from fixed_expenses where user_id = $1 order by created_at", [
          req.userId,
        ])
      ).rows;
    });
  });

  app.get(
    "/api/category-budgets",
    async (req) =>
      (await pool.query("select * from category_budgets where user_id = $1", [req.userId])).rows,
  );

  // A limit of 0 removes that category's cap.
  app.put("/api/category-budgets", async (req, reply) => {
    const body = categoryBody.safeParse(req.body);
    if (!body.success)
      return reply
        .code(400)
        .send({ error: body.error.issues[0]?.message ?? "Invalid category budgets" });
    return tx(async (c) => {
      for (const b of body.data) {
        if (b.monthly_limit > 0) {
          await c.query(
            `insert into category_budgets (user_id, category, monthly_limit) values ($1, $2, $3)
             on conflict (user_id, category) do update set monthly_limit = excluded.monthly_limit`,
            [req.userId, b.category, b.monthly_limit],
          );
        } else {
          await c.query("delete from category_budgets where user_id = $1 and category = $2", [
            req.userId,
            b.category,
          ]);
        }
      }
      return (await c.query("select * from category_budgets where user_id = $1", [req.userId]))
        .rows;
    });
  });
}
