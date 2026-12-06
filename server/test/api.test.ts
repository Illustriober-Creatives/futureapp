import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { pool } from "../src/db.js";

let app: FastifyInstance;
const run = Date.now();

before(async () => {
  app = await buildApp();
});
after(async () => {
  await pool.query("delete from users where email like $1", [`%+${run}@test.local`]);
  await app.close();
  await pool.end();
});

async function signup(tag: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/signup",
    payload: {
      email: `${tag}+${run}@test.local`,
      password: "correct horse battery",
      display_name: tag,
    },
  });
  assert.equal(res.statusCode, 201, res.body);
  const cookie = `listi_token=${res.cookies.find((c) => c.name === "listi_token")!.value}`;
  return { cookie, id: res.json().user.id as string };
}
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const call = (cookie: string, method: Method, url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { cookie } });

describe("auth", () => {
  it("rejects bad input and duplicate emails, then logs in", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      payload: { email: "nope", password: "short" },
    });
    assert.equal(bad.statusCode, 400);
    await signup("dup");
    const dup = await app.inject({
      method: "POST",
      url: "/api/auth/signup",
      payload: { email: `DUP+${run}@test.local`, password: "correct horse battery" },
    });
    assert.equal(dup.statusCode, 409);
    const wrong = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: `dup+${run}@test.local`, password: "wrong password" },
    });
    assert.equal(wrong.statusCode, 401);
    const ok = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: `dup+${run}@test.local`, password: "correct horse battery" },
    });
    assert.equal(ok.statusCode, 200);
    assert.match(String(ok.headers["set-cookie"]), /HttpOnly/i);
  });

  it("requires a session and creates a profile on signup", async () => {
    assert.equal((await app.inject({ method: "GET", url: "/api/wishlist" })).statusCode, 401);
    const u = await signup("prof");
    const me = await call(u.cookie, "GET", "/api/auth/me");
    assert.equal(me.json().user.id, u.id);
    const p = await call(u.cookie, "GET", "/api/profile");
    assert.equal(p.json().display_name, "prof");
  });
});

describe("wishlist", () => {
  it("creates, updates, records prices and deletes", async () => {
    const u = await signup("wish");
    const made = await call(u.cookie, "POST", "/api/wishlist", {
      name: "Headphones",
      price: 12000,
      category: "Tech",
      priority: 4,
    });
    assert.equal(made.statusCode, 201);
    const id = made.json().id;
    const patched = await call(u.cookie, "PATCH", `/api/wishlist/${id}`, {
      priority: 5,
      notes: "wait for sale",
    });
    assert.equal(patched.json().priority, 5);
    const priced = await call(u.cookie, "POST", `/api/wishlist/${id}/price`, { price: 9500 });
    assert.equal(priced.json().price, 9500);
    const hist = await call(u.cookie, "GET", `/api/wishlist/${id}/price-history`);
    assert.equal(hist.json().length, 1);
    assert.equal(
      (await call(u.cookie, "POST", "/api/wishlist", { name: "", price: -1 })).statusCode,
      400,
    );
    assert.equal((await call(u.cookie, "DELETE", `/api/wishlist/${id}`)).statusCode, 200);
    assert.equal((await call(u.cookie, "GET", `/api/wishlist/${id}`)).statusCode, 404);
  });

  it("never shows or changes another user's items", async () => {
    const a = await signup("owner");
    const b = await signup("intruder");
    const id = (await call(a.cookie, "POST", "/api/wishlist", { name: "Secret", price: 1 })).json()
      .id;
    assert.equal((await call(b.cookie, "GET", `/api/wishlist/${id}`)).statusCode, 404);
    assert.equal(
      (await call(b.cookie, "PATCH", `/api/wishlist/${id}`, { name: "Hacked" })).statusCode,
      404,
    );
    assert.equal((await call(b.cookie, "DELETE", `/api/wishlist/${id}`)).statusCode, 404);
    assert.equal(
      (await call(b.cookie, "POST", `/api/wishlist/${id}/price`, { price: 5 })).statusCode,
      404,
    );
    assert.equal(
      (await call(b.cookie, "GET", `/api/wishlist/${id}/price-history`)).json().length,
      0,
    );
    assert.equal((await call(b.cookie, "GET", "/api/wishlist")).json().length, 0);
    assert.equal((await call(a.cookie, "GET", `/api/wishlist/${id}`)).json().name, "Secret");
  });
});

describe("budget and expenses", () => {
  it("upserts the budget and replaces fixed expenses as one unit", async () => {
    const u = await signup("budget");
    assert.equal((await call(u.cookie, "GET", "/api/budget")).json(), null);
    const b = await call(u.cookie, "PUT", "/api/budget", { salary: 100000, payday_day: 25 });
    assert.equal(b.json().salary, 100000);
    assert.equal(
      (await call(u.cookie, "PUT", "/api/budget", { salary: 120000 })).json().payday_day,
      25,
    );
    const e = await call(u.cookie, "PUT", "/api/expenses", [
      { name: "Rent", amount: 30000 },
      { name: "Emergency", amount: 5000, is_savings: true },
    ]);
    assert.equal(e.json().length, 2);
    const e2 = await call(u.cookie, "PUT", "/api/expenses", [{ name: "Rent", amount: 31000 }]);
    assert.equal(e2.json().length, 1);
    await call(u.cookie, "PUT", "/api/category-budgets", [
      { category: "Tech", monthly_limit: 8000 },
      { category: "Food", monthly_limit: 3000 },
    ]);
    const cb = await call(u.cookie, "PUT", "/api/category-budgets", [
      { category: "Food", monthly_limit: 0 },
    ]);
    assert.deepEqual(
      cb.json().map((r: { category: string }) => r.category),
      ["Tech"],
    );
  });
});

describe("payday cycles", () => {
  it("records a cycle, allocates only owned items, tracks the streak and ratings", async () => {
    const u = await signup("cycle");
    const other = await signup("cycleother");
    const mine = (
      await call(u.cookie, "POST", "/api/wishlist", { name: "Mine", price: 100 })
    ).json().id;
    const theirs = (
      await call(other.cookie, "POST", "/api/wishlist", { name: "Theirs", price: 100 })
    ).json().id;
    const first = await call(u.cookie, "POST", "/api/cycles", {
      salary_amount: 100,
      total_deductions: 40,
      savings_amount: 10,
      discretionary_balance: 60,
      item_ids: [mine, theirs],
    });
    assert.equal(first.statusCode, 201);
    assert.equal(first.json().streak, 1);
    const list = (await call(u.cookie, "GET", "/api/cycles")).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].cycle_allocations.length, 1);
    assert.equal(list[0].cycle_allocations[0].wishlist_items.name, "Mine");
    const second = await call(u.cookie, "POST", "/api/cycles", {
      salary_amount: 100,
      total_deductions: 40,
      savings_amount: 10,
      discretionary_balance: 60,
      item_ids: [],
    });
    assert.equal(second.json().streak, 2);
    const allocId = list[0].cycle_allocations[0].id;
    assert.equal(
      (await call(other.cookie, "PATCH", `/api/allocations/${allocId}`, { satisfaction: "regret" }))
        .statusCode,
      404,
    );
    assert.equal(
      (
        await call(u.cookie, "PATCH", `/api/allocations/${allocId}`, { satisfaction: "worth_it" })
      ).json().satisfaction,
      "worth_it",
    );
    await call(u.cookie, "POST", `/api/wishlist/${mine}/purchase`);
    const after = (await call(u.cookie, "GET", "/api/cycles"))
      .json()
      .find((c: { cycle_allocations: unknown[] }) => c.cycle_allocations.length)!;
    assert.equal(after.cycle_allocations[0].status, "purchased");
  });
});

describe("avatar upload", () => {
  it("accepts a small image and rejects other file types", async () => {
    const u = await signup("avatar");
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const form = (type: string, name: string, data: Buffer) => {
      const boundary = "----t" + run;
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
        ),
        data,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      return {
        body,
        headers: { cookie: u.cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
      };
    };
    const ok = await app.inject({
      method: "POST",
      url: "/api/profile/avatar",
      ...form("image/png", "a.png", png),
    });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.match(ok.json().avatar_url, /^\/uploads\/avatars\/.+\.png$/);
    const served = await app.inject({ method: "GET", url: ok.json().avatar_url });
    assert.equal(served.statusCode, 200);
    const bad = await app.inject({
      method: "POST",
      url: "/api/profile/avatar",
      ...form("text/html", "x.html", Buffer.from("<script>")),
    });
    assert.equal(bad.statusCode, 415);
  });
});

describe("login timing", () => {
  it("takes comparable time for unknown and known emails", async () => {
    await signup("timing");
    const time = async (email: string) => {
      const t = process.hrtime.bigint();
      const r = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email, password: "wrong password!" },
      });
      assert.equal(r.statusCode, 401);
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    const unknown = await time(`nobody+${run}@test.local`);
    const known = await time(`timing+${run}@test.local`);
    // An unknown email must not be answered far faster than a real account.
    assert.ok(
      unknown > known * 0.4,
      `unknown ${unknown.toFixed(0)}ms vs known ${known.toFixed(0)}ms`,
    );
  });
});

describe("uploads", () => {
  it("serves images with a no-sniff header", async () => {
    const u = await signup("sniff");
    const boundary = "----s" + run;
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const up = await app.inject({
      method: "POST",
      url: "/api/profile/avatar",
      body,
      headers: { cookie: u.cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
    });
    const served = await app.inject({ method: "GET", url: up.json().avatar_url });
    assert.equal(served.headers["x-content-type-options"], "nosniff");
  });
});

describe("profile edits", () => {
  it("lets a user clear their date of birth", async () => {
    const u = await signup("dob");
    const set = await call(u.cookie, "PUT", "/api/profile", {
      date_of_birth: "1999-04-02",
      bio: "hi",
    });
    assert.equal(set.json().date_of_birth, "1999-04-02");
    const cleared = await call(u.cookie, "PUT", "/api/profile", {
      date_of_birth: "",
      bio: "hi again",
    });
    assert.equal(cleared.statusCode, 200, cleared.body);
    assert.equal(cleared.json().date_of_birth, null);
    assert.equal(cleared.json().bio, "hi again");
  });
});

describe("error responses", () => {
  it("never leaks database details from route plugins", async () => {
    const u = await signup("leak");
    await pool.query("delete from users where id = $1", [u.id]);
    // The cookie is still valid but the account is gone, so the insert violates a foreign key.
    const res = await call(u.cookie, "POST", "/api/wishlist", { name: "Ghost", price: 1 });
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.json(), { error: "Something went wrong" });
  });
});
