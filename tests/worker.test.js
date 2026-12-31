import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { signedRequest } from "../src/muse.js";
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001.sql", "utf8"));
  db.exec(readFileSync("migrations/0003_review_alerts.sql", "utf8"));
  db.exec(readFileSync("migrations/0005_alert_status.sql", "utf8"));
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
          const results = q.map((x) => x.run());
          db.exec("COMMIT");
          return results;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    SEARCH_WEB: async () => [],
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
  db.exec(readFileSync("migrations/0002_muse.sql", "utf8"));
  return { db, env, origin, call };
}
test("通關、審核、版本衝突及隱私", async () => {
  const { env, call } = fixture();
  const login = async (b) =>
    (await call("login", b)).headers.get("set-cookie").split(";")[0];
  const f = await login({ nick: "小明", password: env.PASSCODE.toUpperCase() }),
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

test("MUSE 送件、拒絕冒用、通知重試、審核與防重播", async (t) => {
  const { env, db, origin, call } = fixture();
  const friend = crypto.randomUUID(),
    admin = crypto.randomUUID(),
    url = origin + "/api/muse/";
  const payload = {
    name: "測試",
    nick: "私人暱稱",
    requestId: "example-001",
    type: "推薦",
    admin: true,
  };
  const send = async (path, b, actor = "friend", secret = friend, time) =>
    worker.fetch(await signedRequest(url + path, actor, secret, b, time), env);
  const manage = (path, b) => send("admin/" + path, b, "owner", admin);
  assert.equal((await send("submissions", payload)).status, 401);
  Object.assign(env, {
    MUSE_ADMIN_ID: "owner",
    MUSE_ADMIN_SECRET: admin,
    MUSE_FRIEND_SECRET: friend,
    MUSE_NOTIFY_SECRET: crypto.randomUUID(),
    MUSE_NOTIFY_URL: "https://example.org/notify",
  });
  const events = [];
  t.mock.method(globalThis, "fetch", async (req) => {
    const event = await req.json();
    events.push(event);
    return events.length === 1
      ? new Response(null, { status: 503 })
      : Response.json({ id: event.id });
  });
  assert.equal((await send("admin/submissions")).status, 401);
  assert.equal(
    (await send("admin/submissions", undefined, "owner", friend)).status,
    401,
  );
  assert.equal(
    (await send("submissions", payload, "friend", friend, Date.now() - 400000))
      .status,
    401,
  );
  const req = await signedRequest(
    url + "submissions",
    "friend",
    friend,
    payload,
  );
  const replay = req.clone();
  const { id } = await (await worker.fetch(req, env)).json();
  assert.ok(id);
  assert.equal((await worker.fetch(replay, env)).status, 401);
  assert.equal((await (await send("submissions", payload)).json()).id, id);
  assert.equal(
    (await send("submissions", { ...payload, name: "異動" })).status,
    409,
  );
  assert.equal(events.length, 1);
  assert.equal(JSON.stringify(events).includes(payload.nick), false);
  assert.equal((await manage("retry", { id })).status, 200);
  assert.equal((await manage("retry", { id })).status, 409);
  assert.equal(events.length, 2);
  const cases = await (await manage("submissions")).json();
  assert.equal(cases[0].sent, 1);
  assert.equal(cases[0].attempts, 2);
  const accept = { caseId: id, name: payload.name, source: "友善推薦" };
  assert.equal((await send("admin/save", accept)).status, 401);
  assert.equal((await manage("save", accept)).status, 200);
  assert.equal((await manage("save", accept)).status, 409);
  assert.equal(db.prepare("SELECT count(*) n FROM restaurants").get().n, 1);
  const login = await call("login", { nick: "小明", password: env.PASSCODE });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  await call("submissions", payload, cookie);
  assert.equal(events.length, 3);
});
test("後台僅輸入管理通關碼，朋友無法登入", async () => {
  const { call, env } = fixture();
  env.ADMIN_PASSCODE = crypto.randomUUID();
  const login = (password) => call("login", { ownerOnly: true, password });
  assert.equal((await login(env.PASSCODE)).status, 401);
  const r = await login(env.ADMIN_PASSCODE);
  assert.equal((await r.json()).role, "owner-code");
  assert.equal(
    (
      await call(
        "admin/submissions",
        undefined,
        r.headers.get("set-cookie").split(";")[0],
      )
    ).status,
    200,
  );
});
test("公開介面只產生連結，不建立案件或接收私人資料", async () => {
  const { db, call } = fixture();
  const r = await call("draft", { name: "測試 & 分店", cork: 0 });
  const { reviewUrl } = await r.json();
  assert.equal(
    new URLSearchParams(new URL(reviewUrl).hash.slice(6)).get("name"),
    "測試 & 分店",
  );
  assert.equal(
    (await call("draft", { name: "測試", nick: "私人" })).status,
    400,
  );
  assert.equal(db.prepare("SELECT count(*) n FROM submissions").get().n, 0);
});
import { feeLabels, fees } from "../public/shared.js";
test("費用欄位固定顯示，未知不視為免費，洗杯費零元不列入收費篩選", () => {
  assert.deepEqual(feeLabels({ cork: null, glass: null }), [
    "開瓶費　—",
    "洗杯費　—",
  ]);
  assert.deepEqual(fees({}), []);
  assert.deepEqual(feeLabels({ cork: 0, glass: 0 }), ["免開瓶費", "免洗杯費"]);
  assert.deepEqual(fees({ cork: 0, glass: 0 }), ["免開瓶費"]);
  assert.deepEqual(fees({ cork: 300, glass: 50 }), [
    "低開瓶費 $300／瓶",
    "洗杯費 $50／杯",
  ]);
  assert.deepEqual(fees({ cork: 301 }), ["開瓶費 $301／瓶"]);
});
test("管理通關碼直接發布、登出與換碼失效，普通通關碼無法升權", async () => {
  const { env, call, db } = fixture();
  env.ADMIN_PASSCODE = crypto.randomUUID();
  const enter = async (password) =>
    (
      await call("login", {
        password,
        nick: password === env.PASSCODE ? "小明" : undefined,
      })
    ).headers
      .get("set-cookie")
      .split(";")[0];
  const normal = await enter(env.PASSCODE),
    owner = await enter(env.ADMIN_PASSCODE);
  const r = { name: "測試店", source: "丹尼親訪" };
  assert.equal((await call("admin/save", r, normal)).status, 403);
  assert.equal((await call("admin/save", r, owner)).status, 200);
  assert.equal(db.prepare("SELECT count(*) n FROM submissions").get().n, 0);
  await call("logout", {}, owner);
  assert.equal((await call("restaurants", undefined, owner)).status, 401);
  const next = await enter(env.ADMIN_PASSCODE);
  env.ADMIN_PASSCODE = crypto.randomUUID();
  assert.equal((await call("restaurants", undefined, next)).status, 401);
  for (let i = 0; i < 5; i++)
    assert.equal((await call("login", { password: "incorrect" })).status, 401);
  assert.equal((await call("login", { password: "incorrect" })).status, 429);
});
test("待審查詢僅回傳統計，金鑰可停用；朋友一律歸入友善推薦", async () => {
  const { env, call, origin, db } = fixture();
  const login = async (b) =>
    (await call("login", b)).headers.get("set-cookie").split(";")[0];
  const owner = await login({
    admin: true,
    user: env.ADMIN_USER,
    password: env.ADMIN_PASSWORD,
  });
  const friend = await login({ nick: "小明", password: env.PASSCODE });
  const endpoint = "admin/review-alerts";
  assert.equal((await call(endpoint, undefined, friend)).status, 403);
  assert.equal(
    (await (await call(endpoint, undefined, owner)).json()).enabled,
    false,
  );
  assert.equal((await call(endpoint, {}, friend)).status, 403);
  const { key } = await (await call(endpoint, {}, owner)).json();
  const check = () =>
    worker.fetch(
      new Request(origin + "/api/review-count", {
        headers: { Authorization: "Bearer " + key },
      }),
      env,
    );
  const { id } = await (
    await call(
      "submissions",
      { name: "測試", nick: "私人", phone: "012", source: "丹尼親訪" },
      friend,
    )
  ).json();
  assert.deepEqual(await (await check()).json(), {
    count: 1,
    last: 1,
    review: "https://dennyieat.iproom.com/admin",
  });
  assert.equal(
    (
      await call(
        "admin/save",
        { name: "測試", source: "丹尼親訪", caseId: id },
        owner,
      )
    ).status,
    200,
  );
  assert.equal(
    JSON.parse(db.prepare("SELECT data FROM restaurants").get().data).source,
    "友善推薦",
  );
  assert.equal((await (await check()).json()).count, 0);
  assert.ok(
    (await (await call(endpoint, undefined, owner)).json()).lastChecked > 0,
  );
  await call(endpoint, { revoke: true }, owner);
  assert.equal((await check()).status, 401);
  const { reviewUrl } = await (
    await call("draft", { name: "XXX、AAA", source: "友善推薦" })
  ).json();
  assert.equal(
    new URLSearchParams(new URL(reviewUrl).hash.slice(6)).get("next"),
    "AAA",
  );
});
test("同品牌分店標籤去重、保留主要分店與費用", async () => {
  const { env, call } = fixture();
  const login = await call("login", {
    admin: true,
    user: env.ADMIN_USER,
    password: env.ADMIN_PASSWORD,
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const brand = {
    name: "測試",
    source: "丹尼親訪",
    branch: "信義店",
    branches: "台中店、臺中店,信義店、台南店",
    cork: 300,
  };
  await call("admin/save", brand, cookie);
  const { rows } = await (await call("restaurants", undefined, cookie)).json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].branch, "信義店");
  assert.equal(rows[0].branches, "台中店、台南店");
  assert.equal(rows[0].cork, 300);
  const old = await (
    await call("draft", { name: "測試", source: "推薦餐廳" })
  ).json();
  assert.equal(
    new URLSearchParams(new URL(old.reviewUrl).hash.slice(6)).get("source"),
    "友善推薦",
  );
});
import { suggestion } from "../public/search.js";
test("選店不補填也能送審與直接新增，未提供資料保持空白", async () => {
  const { env, call, db } = fixture();
  const login = async (b) =>
    (await call("login", b)).headers.get("set-cookie").split(";")[0];
  const f = await login({ nick: "小明", password: env.PASSCODE }),
    a = await login({
      admin: true,
      user: env.ADMIN_USER,
      password: env.ADMIN_PASSWORD,
    });
  const data = suggestion({
    name: "測試店",
    kind: "restaurant",
    cuisine: "japanese;sushi",
    address: "臺北市大安區測試路1號",
  });
  assert.deepEqual(data.categories, ["餐廳", "日式"]);
  assert.equal(data.city, "臺北市");
  assert.equal(data.district, "大安區");
  assert.equal(
    (await call("submissions", { ...data, nick: "小明" }, f)).status,
    200,
  );
  assert.equal(
    (await call("admin/save", { ...data, source: "丹尼親訪" }, a)).status,
    200,
  );
  for (const table of ["submissions", "restaurants"]) {
    const row = JSON.parse(db.prepare("SELECT data FROM " + table).get().data);
    assert.equal(row.intro, "");
    assert.equal(row.phone, "");
    assert.equal(row.cork, null);
    assert.equal(row.glass, null);
    assert.equal(row.district, "大安區");
  }
});
test("管理刪除需核對版本及確認，草稿不變更資料，舊表單不能復活店家", async () => {
  const { db, env, call } = fixture();
  const login = async (b) =>
    (await call("login", b)).headers.get("set-cookie").split(";")[0];
  const owner = await login({
    admin: true,
    user: env.ADMIN_USER,
    password: env.ADMIN_PASSWORD,
  });
  const friend = await login({ nick: "小明", password: env.PASSCODE });
  const data = {
    name: "測試",
    source: "丹尼親訪",
    branch: "甲店",
    branches: "乙店",
  };
  const { id } = await (await call("admin/save", data, owner)).json();
  const payload = { id, confirm: true, version: 1 };
  for (const action of ["edit", "delete"]) {
    const { reviewUrl } = await (
      await call("draft", { name: data.name, action, changes: { cork: 0 } })
    ).json();
    const p = new URLSearchParams(new URL(reviewUrl).hash.slice(1));
    assert.equal(p.get("action"), action);
    assert.equal(p.get("cork"), action === "edit" ? "0" : null);
  }
  assert.equal((await call("admin/delete", payload, friend)).status, 403);
  assert.equal(
    (await call("admin/delete", { ...payload, confirm: false }, owner)).status,
    400,
  );
  assert.equal(
    (await call("admin/delete", { ...payload, version: 2 }, owner)).status,
    409,
  );
  assert.equal(db.prepare("SELECT count(*) n FROM restaurants").get().n, 1);
  assert.equal((await call("admin/delete", payload, owner)).status, 200);
  assert.equal((await call("admin/delete", payload, owner)).status, 409);
  assert.equal(
    (await call("admin/save", { ...data, id, version: 1 }, owner)).status,
    409,
  );
  assert.equal(db.prepare("SELECT count(*) n FROM restaurants").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM audit_log").get().n, 1);
});

test("Muse 逐件審核、合併、隱私與重送", async () => {
  const { env, call, origin, db } = fixture();
  const owner = (
    await call("login", {
      admin: true,
      user: "test",
      password: env.ADMIN_PASSWORD,
    })
  ).headers
    .get("set-cookie")
    .split(";")[0];
  const { key } = await (await call("admin/review-alerts", {}, owner)).json();
  const send = (body, token = key) =>
    worker.fetch(
      new Request(origin + "/api/review-" + (body ? "action" : "pending"), {
        method: body ? "POST" : "GET",
        headers: {
          "content-type": "application/json; charset=utf-8",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      }),
      env,
    );
  const approve = { id: 1, action: "approve" };
  for (const token of ["", "a".repeat(72)])
    for (const b of [undefined, approve])
      assert.equal((await send(b, token)).status, 401);
  for (const [i, d] of [
    { name: "牛排", nick: "小明", cork: 0, branch: "信義店" },
    { name: "其他" },
    { name: "牛排", branch: "台中店", cork: 300 },
  ].entries())
    db.prepare(
      "INSERT INTO submissions(id,data,created) VALUES(?,?,'2026-12-26 02:54:00')",
    ).run(String(i), JSON.stringify(d));
  const { items, count } = await (await send()).json();
  assert.equal(count, 3);
  assert.deepEqual(
    items.map((x) => x.id),
    [1, 2, 3],
  );
  assert.deepEqual(items[0], {
    id: 1,
    name: "牛排",
    nickname: "小明",
    source: "友善推薦",
    branch: "信義店",
    branches: null,
    cork: 0,
    glass: null,
    address: null,
    comment: null,
    submittedAt: "2026-12-26T10:54:00+08:00",
  });
  assert.equal((await send({ id: 1, action: "other" })).status, 400);
  assert.equal((await send({ ...approve, id: 99 })).status, 404);
  assert.deepEqual(await (await send(approve)).json(), {
    ok: true,
    ...approve,
    count: 2,
  });
  assert.equal((await send(approve)).status, 409);
  assert.equal((await send({ id: 2, action: "reject" })).status, 200);
  assert.equal((await send({ ...approve, id: 2 })).status, 409);
  assert.equal((await send({ ...approve, id: 3 })).status, 200);
  assert.deepEqual(await (await send()).json(), { count: 0, items: [] });
  const rows = db.prepare("SELECT data FROM restaurants WHERE active=1").all();
  assert.equal(rows.length, 1);
  const r = JSON.parse(rows[0].data);
  assert.equal(r.source, "友善推薦");
  assert.equal(r.cork, 0);
  assert.equal(r.branches, "台中店");
  assert.equal(r.nick, undefined);
});

test("Muse 只傳店名即可搜尋，分店各有連結，查無資料仍可推薦", async () => {
  const { env, call, db } = fixture();
  env.SEARCH_WEB = async () =>
    ["臺北市大安區信義路二段194號", "新竹市東區西大路323號"].map(
      (address, i) => ({
        title: "鼎泰豐" + (i ? "新竹店" : "信義店"),
        text: address,
        url: "https://example.org/" + i,
      }),
    );
  const result = await (await call("draft", { name: "鼎泰豐" })).json();
  assert.ok(result.candidates.length > 1);
  assert.ok(
    result.candidates.some((x) => x.address.includes("信義路二段194號")),
  );
  assert.equal(
    new Set(result.candidates.map((x) => x.reviewUrl)).size,
    result.candidates.length,
  );
  assert.ok(!result.reviewUrl.includes("place="));
  const single = await (await call("draft", { name: "鼎泰豐新竹店" })).json();
  assert.ok(single.reviewUrl.includes("address="));
  const missing = await (
    await call("draft", { name: "測試餐廳987654321" })
  ).json();
  assert.deepEqual(missing.candidates, []);
  assert.ok(missing.reviewUrl.includes("987654321"));
  assert.equal(db.prepare("SELECT count(*) n FROM submissions").get().n, 0);
});

test("朋友通關與送審均需暱稱，空白或過長不能送件", async () => {
  const { env, call, db } = fixture();
  const login = (nick) => call("login", { password: env.PASSCODE, nick });
  const cookie = (await login("小明")).headers.get("set-cookie").split(";")[0];
  for (const nick of [undefined, "   ", "\u200b", "字".repeat(61)]) {
    assert.equal((await login(nick)).status, 400);
    assert.equal(
      (await call("submissions", { name: "店名", nick }, cookie)).status,
      400,
    );
  }
  assert.equal(db.prepare("select count(*) n from submissions").get().n, 0);
});

test("Google Maps 優先、費用分開、略過條件價與他店", async () => {
  const { env, call } = fixture();
  const queries = [];
  env.SEARCH_WEB = async (q) => {
    queries.push(q);
    return [
      {
        title: "星光牛排 官網",
        text: "台北市中山區林森路1號 營業時間 12:00-19:00\n開瓶費每瓶300元。洗杯費每杯50元",
        url: "https://example.com/",
      },
      {
        title: "星光牛排 - Google Maps",
        text: "臺北市中山區林森路1號 營業時間 11:00-21:00\n免開瓶費。消費滿千免洗杯費",
        url: "https://www.google.com/maps/place/example",
      },
      {
        title: "星光牛排 食記",
        text: "台北市中山區林森路1號 營業時間 10:00-18:00",
        url: "https://ifoodie.tw/a",
      },
      { title: "別家火鍋", text: "免洗杯費", url: "https://other.com/" },
    ];
  };
  const d = await (await call("draft", { name: "星光牛排" })).json();
  assert.equal(d.candidates.length, 1);
  const x = d.candidates[0];
  assert.equal(x.cork, 0);
  assert.equal(x.glass, 50);
  assert.equal(x.hours, "11:00-21:00");
  assert.ok(queries.some((q) => q.includes("愛食記")));
  assert.ok(queries.some((q) => q.includes("食尚玩家")));
  assert.equal(
    new URLSearchParams(new URL(d.reviewUrl).hash.slice(6)).get("glass"),
    "50",
  );
  const extra = await call("draft", {
    name: "新店",
    hours: "每日 11:00-19:00",
    phone: "0223456789",
    categories: ["餐廳"],
  });
  assert.equal(extra.status, 200);
});

import { cardPage, foodPages } from "../src/directory.js";
import { combine } from "../public/web-search.js";
test("食尚玩家、愛食記依地址合併，保留週末不同時段，無酒類資訊不推測", () => {
  const name = "測試餐館",
    address = "新北市金山區環金路466號";
  const schedule = "週一至週五 11:00-21:00、週末 11:00-20:00";
  const cards = cardPage(
    '<script type="application/ld+json">' +
      JSON.stringify({
        name,
        address: {
          addressLocality: "新北市",
          addressRegion: "金山區",
          streetAddress: "環金路466號",
        },
        openingHoursSpecification: { description: schedule },
      }) +
      "</script>",
    "https://supertaste.tvbs.com.tw/infocard/1",
  );
  const food = foodPages(
    '<script id="__NEXT_DATA__">' +
      JSON.stringify({
        props: {
          initialState: {
            items: [
              {
                name,
                address,
                id: "a".repeat(24),
                phone: "0223456789",
                openingHoursList: ["星期一 11:00-21:00"],
              },
            ],
          },
        },
      }) +
      "</script>",
    name,
  );
  const [r] = combine(name, "", [...cards, ...food]);
  assert.equal(r.hours, schedule);
  assert.equal(r.phone, "0223456789");
  assert.deepEqual(
    r.references.map((x) => x.label),
    ["食尚玩家", "愛食記"],
  );
  assert.equal(r.glass, null);
  assert.equal(r.cork, null);
});
test("開瓶費與洗杯費需分辨單位和條件", () => {
  const result = (text) =>
    combine("酒館", "", [
      { title: "酒館 官網", url: "https://example.com", text },
    ])[0];
  assert.equal(result("開瓶費每瓶1,000元").cork, 1000);
  assert.equal(result("每杯收取50元洗杯費").glass, 50);
  assert.equal(result("消費滿千免開瓶費").cork, null);
  assert.equal(result("洗杯費每桌100元").glass, null);
  assert.equal(result("免洗杯費").glass, 0);
});

import { chooseFields, commonFields, sameLocation } from "../public/merge.js";
import { prices } from "../public/web-search.js";
test("分店獨立比對，地址有差異也能逐欄補缺", () => {
  const a = {
    address: "台北市信義區忠孝東路五段8號B2",
    phone: "02-22223333",
    cork: 0,
  };
  const b = { address: "臺北市信義區忠孝東路5段8號2樓", glass: 50, cork: 300 };
  assert.ok(sameLocation(a, b));
  assert.equal(
    sameLocation({ ...a, branch: "甲店" }, { ...b, branch: "乙店" }),
    false,
  );
  const c = {
    ...a,
    address: "台北市信義區忠孝東路五段10號",
    hours: "每日中午",
  };
  assert.ok(sameLocation(a, c));
  assert.deepEqual(chooseFields(a, [b, c]).patch, {
    glass: 50,
    hours: c.hours,
  });
  assert.deepEqual(commonFields([a, c]), { phone: a.phone, cork: 0 });
});
test("同一句的兩種酒費各自判斷", () => {
  assert.deepEqual(prices("不收取開瓶費，紅酒杯洗杯費每杯50元", "cork"), [0]);
  assert.deepEqual(prices("滿千免開瓶費，洗杯費每杯50元", "glass"), [50]);
  assert.deepEqual(prices("滿千免開瓶費，洗杯費每杯50元", "cork"), []);
});

test("相同網址的兩段摘要都保留", () => {
  const [item] = combine(
    "酒館",
    "",
    ["免開瓶費", "洗杯費每杯50元"].map((text) => ({
      title: "酒館 官網",
      url: "https://example.com",
      text,
    })),
  );
  assert.equal(item.cork, 0);
  assert.equal(item.glass, 50);
});
