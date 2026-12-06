import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool, tx } from "../db.js";
import { requireUser } from "../auth.js";

const money = z.number().min(0).max(1e10);
const cycleBody = z.object({
  salary_amount: money,
  total_deductions: money,
  savings_amount: money,
  discretionary_balance: money,
  item_ids: z.array(z.string().uuid()).max(500).default([]),
});
const rateBody = z.object({ satisfaction: z.enum(["worth_it", "regret"]) });

const LIST_SQL = `
  select c.*, coalesce(json_agg(json_build_object(
      'id', a.id, 'status', a.status, 'satisfaction', a.satisfaction, 'wishlist_item_id', a.wishlist_item_id,
      'wishlist_items', json_build_object('name', w.name, 'emoji', w.emoji, 'price', w.price, 'category', w.category)
    ) order by a.allocated_at) filter (where a.id is not null), '[]') as cycle_allocations
  from payday_cycles c
  left join cycle_allocations a on a.cycle_id = c.id
  left join wishlist_items w on w.id = a.wishlist_item_id
  where c.user_id = $1
  group by c.id
  order by c.created_at desc`;

export async function cycleRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireUser);

  app.get("/api/cycles", async (req) => (await pool.query(LIST_SQL, [req.userId])).rows);

  app.post("/api/cycles", async (req, reply) => {
    const body = cycleBody.safeParse(req.body);
    if (!body.success)
      return reply
        .code(400)
        .send({ error: body.error.issues[0]?.message ?? "Invalid payday cycle" });
    const d = body.data;
    const result = await tx(async (c) => {
      // Only allocate items this user owns.
      const owned = d.item_ids.length
        ? (
            await c.query(
              "select id from wishlist_items where user_id = $1 and id = any($2::uuid[])",
              [req.userId, d.item_ids],
            )
          ).rows.map((r) => r.id)
        : [];
      const last = (
        await c.query(
          "select cycle_month from payday_cycles where user_id = $1 order by cycle_month desc limit 1",
          [req.userId],
        )
      ).rows[0];
      const cycle = (
        await c.query(
          `insert into payday_cycles (user_id, cycle_month, salary_amount, total_deductions, savings_amount, discretionary_balance)
         values ($1, current_date, $2, $3, $4, $5) returning *`,
          [
            req.userId,
            d.salary_amount,
            d.total_deductions,
            d.savings_amount,
            d.discretionary_balance,
          ],
        )
      ).rows[0];
      for (const id of owned) {
        await c.query(
          "insert into cycle_allocations (cycle_id, wishlist_item_id) values ($1, $2)",
          [cycle.id, id],
        );
      }
      // The streak counts back-to-back paydays that fall within 35 days of each other.
      let streak = 1;
      if (last?.cycle_month) {
        const gapDays = (Date.now() - new Date(last.cycle_month).getTime()) / 86_400_000;
        if (gapDays <= 35) {
          const cur = (
            await c.query("select streak from profiles where user_id = $1", [req.userId])
          ).rows[0];
          streak = Number(cur?.streak ?? 0) + 1;
        }
      }
      await c.query(
        "insert into profiles (user_id, streak) values ($1, $2) on conflict (user_id) do update set streak = excluded.streak",
        [req.userId, streak],
      );
      return { cycle, streak };
    });
    return reply.code(201).send(result);
  });

  app.patch("/api/allocations/:id", async (req, reply) => {
    const p = z.object({ id: z.string().uuid() }).safeParse(req.params);
    const body = rateBody.safeParse(req.body);
    if (!p.success || !body.success) return reply.code(400).send({ error: "Invalid rating" });
    const r = await pool.query(
      `update cycle_allocations a set satisfaction = $3
       from payday_cycles c where a.id = $1 and a.cycle_id = c.id and c.user_id = $2 returning a.*`,
      [p.data.id, req.userId, body.data.satisfaction],
    );
    return r.rows[0] ?? reply.code(404).send({ error: "Allocation not found" });
  });
}
