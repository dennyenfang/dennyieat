import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
test("通關、審核、版本衝突及隱私", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001.sql", "utf8"));
  const env = {
    DB: {
      prepare: (s) => ({
        bind: (...a) => {
          const q = db.prepare(s);
          return {
            run: () => q.run(...a),
            first: () => q.get(...a),
            all: () => ({ results: q.all(...a) }),
          };
        },
      }),
      batch: (q) => {
        db.exec("BEGIN");
        try {
          q.forEach((x) => x.run());
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    PASSCODE: crypto.randomUUID(),
    ADMIN_USER: "test",
    ADMIN_PASSWORD: crypto.randomUUID(),
  };
  const origin = "https://example.org";
  const call = (p, b, cookie = "") =>
    worker.fetch(
      new Request(origin + "/api/" + p, {
        method: b ? "POST" : "GET",
        body: JSON.stringify(b),
        headers: { "content-type": "application/json", origin, cookie },
      }),
      env,
    );
  const login = async (b) =>
    (await call("login", b)).headers.get("set-cookie").split(";")[0];
  const f = await login({ password: env.PASSCODE.toUpperCase() }),
    a = await login({
      admin: true,
      user: "test",
      password: env.ADMIN_PASSWORD,
    });
  const { id } = await (
    await call("submissions", { name: "測試", nick: "私人暱稱" }, f)
  ).json();
  const data = {
    caseId: id,
    name: "測試",
    source: "友善推薦",
    cork: 0,
    glass: 30,
    nick: "私人暱稱",
  };
  const save = (b) => call("admin/save", b, a);
  assert.equal((await call("admin/save", data, f)).status, 403);
  assert.equal((await save(data)).status, 200);
  assert.equal((await save(data)).status, 409);
  const { rows } = await (await call("restaurants", undefined, f)).json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nick, undefined);
  assert.equal((await save(rows[0])).status, 200);
  assert.equal((await save(rows[0])).status, 409);
  env.PASSCODE = crypto.randomUUID();
  assert.equal((await call("restaurants", undefined, f)).status, 401);
});
