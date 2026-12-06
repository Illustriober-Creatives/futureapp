import pg from "pg";

// Return numeric columns as JS numbers (the frontend does arithmetic on them).
pg.types.setTypeParser(1700, (v) => parseFloat(v));
// Return DATE columns as plain "YYYY-MM-DD" strings, not Date objects.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  let broken = false;
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    try {
      await c.query("rollback");
    } catch {
      broken = true;
    }
    throw e;
  } finally {
    c.release(broken);
  }
}
