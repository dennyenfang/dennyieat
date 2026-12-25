import { cats, sources, fee } from "../public/shared.js";
const hash = async (s) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
const headers = { "cache-control": "private,no-store" };
const json = (v, status = 200, h = {}) =>
  Response.json(v, { status, headers: { ...headers, ...h } });
const fail = (e = "無法存取", s = 403) => json({ error: e }, s);
function clean(x, admin) {
  const o = {};
  for (const k of (admin
    ? "name branch city district address intro phone hours booking map source denny comment lat lng"
    : "name branch address nick comment type target"
  ).split(" ")) {
    o[k] = String(x[k] ?? "").trim();
    if (o[k].length > 1000) throw Error("欄位過長");
  }
  if (!o.name || (!admin && !o.nick)) throw Error("請填寫必填欄位");
  if (admin) {
    if (!sources.includes(o.source) || Array.from(o.intro).length > 50)
      throw Error("請確認來源及介紹字數");
    for (const k of ["map", "booking"])
      if (o[k] && !/^https:\/\//i.test(o[k])) throw Error("請使用 HTTPS 網址");
    o.categories = cats.filter((c) => x.categories?.includes(c));
  }
  return { ...o, cork: fee(x.cork), glass: fee(x.glass) };
}
export default {
  async fetch(req, e) {
    const u = new URL(req.url),
      p = u.pathname.slice(5),
      post = req.method === "POST";
    const sql = (q, ...a) => e.DB.prepare(q).bind(...a);
    if (
      post &&
      (req.headers.get("origin") !== u.origin ||
        req.headers.get("content-type") !== "application/json")
    )
      return fail();
    if (!post && req.method !== "GET") return fail();
    let b = {};
    if (post) {
      const body = await req.text();
      if (body.length > (p === "admin/save" ? 3000000 : 18000))
        return fail("內容過長", 413);
      try {
        b = JSON.parse(body);
        if (!b || typeof b !== "object") throw 0;
      } catch {
        return fail();
      }
    }
    const ip = await hash(req.headers.get("cf-connecting-ip") || "local"),
      now = Date.now();
    if (post) {
      const n = await sql(
        "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET count=CASE WHEN expires<? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<? THEN excluded.expires ELSE expires END RETURNING count",
        ip,
        now + 60000,
        now,
        now,
      ).first();
      if (n.count > 30) return fail("請稍後再試", 429);
    }
    const generation = (role) =>
      hash(
        role === "admin"
          ? JSON.stringify([e.ADMIN_USER, e.ADMIN_PASSWORD])
          : String(e.PASSCODE).toLowerCase(),
      );
    if (post && p === "login") {
      const role = b.admin ? "admin" : "friend";
      if (
        b.admin
          ? !e.ADMIN_PASSWORD ||
            !e.ADMIN_USER ||
            b.user !== e.ADMIN_USER ||
            b.password !== e.ADMIN_PASSWORD
          : !e.PASSCODE ||
            String(b.password || "").toLowerCase() !== e.PASSCODE.toLowerCase()
      )
        return fail("驗證失敗，請重新輸入", 401);
      const token = crypto.randomUUID() + crypto.randomUUID();
      await sql(
        "INSERT INTO sessions VALUES(?,?,?)",
        await hash(token),
        role,
        await generation(role),
      ).run();
      return json({ role }, 200, {
        "set-cookie":
          "dg=" +
          token +
          "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000",
      });
    }
    const token = await hash(
      req.headers.get("cookie")?.match(/(?:^|; )dg=([a-f0-9-]+)/)?.[1] || "",
    );
    const session = await sql(
      "SELECT * FROM sessions WHERE token=?",
      token,
    ).first();
    if (!session || session.generation !== (await generation(session.role)))
      return fail("請先通關", 401);
    const admin = session.role === "admin";
    if (post && p === "logout") {
      await sql("DELETE FROM sessions WHERE token=?", token).run();
      return json({});
    }
    if (!post && p === "restaurants") {
      const rows = (
        await sql(
          "SELECT * FROM restaurants " +
            (admin ? "" : "WHERE active=1") +
            " ORDER BY rowid DESC",
        ).all()
      ).results;
      return json({
        admin,
        photos: !!e.PHOTOS,
        rows: rows.map(({ data, ...r }) => ({ ...JSON.parse(data), ...r })),
      });
    }
    if (post && p === "submissions") {
      const id = crypto.randomUUID();
      try {
        b = clean(b, false);
      } catch (err) {
        return fail(err.message, 400);
      }
      await sql(
        "INSERT INTO submissions(id,data) VALUES(?,?)",
        id,
        JSON.stringify(b),
      ).run();
      return json({ id });
    }
    if (!post && p.startsWith("photo/")) {
      const row = await sql(
        "SELECT json_extract(data,'$.photo') AS photo FROM restaurants WHERE id=? AND active=1",
        p.slice(6),
      ).first();
      const obj = row?.photo && (await e.PHOTOS.get(row.photo));
      return obj
        ? new Response(obj.body, {
            headers: {
              ...headers,
              "content-type": "image/jpeg",
              "x-content-type-options": "nosniff",
            },
          })
        : fail();
    }
    if (!admin) return fail();
    if (!post && p === "admin/submissions")
      return json(
        (
          await sql(
            "SELECT * FROM submissions WHERE status IN ('待審','暫存') ORDER BY rowid DESC",
          ).all()
        ).results,
      );
    if (post && p === "admin/decision" && ["拒絕", "暫存"].includes(b.status)) {
      await sql(
        "UPDATE submissions SET status=? WHERE id=? AND status IN ('待審','暫存')",
        b.status,
        b.id,
      ).run();
      return json({});
    }
    if (post && p === "admin/save") {
      const id = b.id || crypto.randomUUID(),
        old = await sql("SELECT * FROM restaurants WHERE id=?", id).first();
      let data;
      try {
        data = clean(b, true);
      } catch (err) {
        return fail(err.message, 400);
      }
      if (old) data.photo = JSON.parse(old.data).photo;
      if (b.image) {
        if (!e.PHOTOS) return fail("尚未啟用圖片儲存", 503);
        const bytes = Uint8Array.from(atob(b.image), (c) => c.charCodeAt(0));
        if (bytes[0] !== 255 || bytes[1] !== 216 || !b.license) return fail();
        data.photo = crypto.randomUUID();
        await e.PHOTOS.put(data.photo, bytes, {
          customMetadata: {
            license: String(b.license).slice(0, 300),
            restaurant: id,
          },
        });
      }
      const q = b.caseId
        ? sql(
            "UPDATE submissions SET status='核准' WHERE id=? AND status IN ('待審','暫存')",
            b.caseId,
          )
        : null;
      const guard = q ? " AND changes()=1" : "";
      const write = old
        ? sql(
            "UPDATE restaurants SET data=?,active=?,version=version+1 WHERE id=? AND version=?" +
              guard,
            JSON.stringify(data),
            b.active === 0 ? 0 : 1,
            id,
            b.version ?? 0,
          )
        : sql(
            "INSERT INTO restaurants(id,data) SELECT ?,? WHERE 1" + guard,
            id,
            JSON.stringify(data),
          );
      try {
        await e.DB.batch(
          [
            q,
            write,
            sql(
              "SELECT CASE WHEN changes()=0 THEN json('conflict') ELSE 1 END",
            ),
          ].filter(Boolean),
        );
      } catch {
        return fail("資料已變動，請重新整理並核對", 409);
      }
      return json({ id });
    }
    return fail();
  },
};
