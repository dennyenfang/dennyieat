import { candidates } from "./candidates.js";
import { branchTags, otherBranches } from "../public/shared.js";
import { cats, sources, fee } from "../public/shared.js";
import { authenticate, configured, notify } from "./muse.js";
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
function validNick(nick) {
  return (
    typeof nick === "string" &&
    nick.trim().length > 0 &&
    nick.trim().length <= 60 &&
    /[^\s\p{C}\p{M}]/u.test(nick)
  );
}
function clean(x, admin) {
  const o = {};
  for (const k of (admin
    ? "name branch city district address intro phone hours booking map source denny comment lat lng feeNote"
    : "name branch city district address intro phone hours booking map nick comment type target lat lng"
  ).split(" ")) {
    o[k] = String(x[k] ?? "").trim();
    if (o[k].length > 1000) throw Error("欄位過長");
  }
  const branches = branchTags(o.branch);
  o.branch = branches.shift() || "";
  o.branches = otherBranches(o.branch, ...branches, x.branches);
  if (o.branches.length > 1000) throw Error("分店標籤過長");
  if (!o.name)
    o.name = String(x.searchName || "")
      .trim()
      .slice(0, 180);
  if (!o.name) throw Error("請先搜尋店家");
  if (admin) {
    if (o.source === "推薦餐廳") o.source = "友善推薦";
    if (!sources.includes(o.source) || Array.from(o.intro).length > 50)
      throw Error("請確認來源及介紹字數");
  }
  for (const k of ["map", "booking"])
    if (o[k] && !/^https:\/\//i.test(o[k])) throw Error("請使用 HTTPS 網址");
  o.categories = cats.filter((c) => x.categories?.includes(c));
  if (/^[nwr]\d+$/.test(x.osm)) o.osm = x.osm;
  return { ...o, cork: fee(x.cork), glass: fee(x.glass) };
}
export default {
  async fetch(req, e, ctx) {
    const u = new URL(req.url),
      muse = u.pathname.startsWith("/api/muse/"),
      p = u.pathname.slice(muse ? 10 : 5),
      post = req.method === "POST";
    const sql = (q, ...a) => e.DB.prepare(q).bind(...a);
    async function publish(b, id, pendingOnly = false) {
      const old = await sql("SELECT * FROM restaurants WHERE id=?", id).first();
      if (b.id && !old) return fail("找不到原店家，請重新整理", 409);
      let data;
      try {
        data = clean(b, true);
      } catch (err) {
        return fail(err.message, 400);
      }
      if (!old && b.caseId) data.source = "友善推薦";
      if (old) {
        const prior = JSON.parse(old.data);
        data.photo = prior.photo;
        if (!Object.hasOwn(b, "feeNote") && prior.feeNote)
          data.feeNote = prior.feeNote;
        if (!Object.hasOwn(b, "branches"))
          data.branches = otherBranches(data.branch, prior.branches);
      }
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
            "UPDATE submissions SET status='核准' WHERE id=? AND " +
              (pendingOnly ? "status='待審'" : "status IN ('待審','暫存')"),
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
    if (
      !muse &&
      ["review-count", "review-pending", "review-action"].includes(p)
    ) {
      const bearer = req.headers
        .get("authorization")
        ?.match(/^Bearer ([a-f0-9-]{72})$/)?.[1];
      if (
        !bearer ||
        !(await sql(
          "SELECT id FROM review_alerts WHERE digest=?",
          await hash(bearer),
        ).first())
      )
        return fail("未授權", 401);

      if (req.method !== (p === "review-action" ? "POST" : "GET"))
        return fail("不支援此方法", 405);
      if (p === "review-count") {
        const { count, last } = await sql(
          "SELECT count(*) AS count,max(rowid) AS last FROM submissions WHERE status='待審'",
        ).first();
        await sql(
          "UPDATE review_alerts SET last_checked=? WHERE digest=?",
          Date.now(),
          await hash(bearer),
        ).run();
        return json({
          count,
          last,
          review: "https://dennyieat.iproom.com/admin",
        });
      }

      if (p === "review-pending") {
        const { results } = await sql(
          "SELECT rowid AS id,data,strftime('%Y-%m-%dT%H:%M:%S+08:00',created,'+8 hours') AS submittedAt FROM submissions WHERE status='待審' ORDER BY rowid",
        ).all();
        const items = results.map(({ id, data, submittedAt }) => {
          const d = JSON.parse(data);
          return {
            id,
            name: d.name || null,
            branch: d.branch || null,
            branches: d.branches || null,
            address: d.address || null,
            cork: d.cork ?? null,
            glass: d.glass ?? null,
            source: "友善推薦",
            nickname: d.nick || null,
            comment: d.comment || null,
            submittedAt,
          };
        });
        return json({ count: items.length, items });
      }
      if (
        req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        return fail("請使用 JSON", 415);
      const body = await req.json().catch(() => null);
      const { id, action } = body ?? {};
      if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !["approve", "reject"].includes(action) ||
        Object.keys(body).length !== 2
      )
        return fail("請提供單一案件序號及 approve 或 reject", 400);
      const row = await sql(
        "SELECT id,data,status FROM submissions WHERE rowid=?",
        id,
      ).first();
      if (!row) return fail("找不到案件", 404);
      if (row.status !== "待審") return fail("案件已處理或不在待審清單", 409);
      if (action === "reject") {
        if (
          !(await sql(
            "UPDATE submissions SET status='拒絕' WHERE id=? AND status='待審' RETURNING id",
            row.id,
          ).first())
        )
          return fail("案件已處理", 409);
      } else {
        const d = JSON.parse(row.data);
        const existing = await sql(
          "SELECT * FROM restaurants WHERE id=? OR trim(json_extract(data,'$.name'))=? ORDER BY (id=?) DESC LIMIT 1",
          d.target || "",
          d.name,
          d.target || "",
        ).first();
        let draft = { ...d, source: "友善推薦" };
        if (existing) {
          const old = JSON.parse(existing.data);
          draft = {
            ...old,
            id: existing.id,
            version: existing.version,
            active: existing.active,
            branches: otherBranches(
              old.branch,
              old.branches,
              d.branch,
              d.branches,
            ),
          };
          if (existing.id === d.target && d.comment)
            draft.comment = [old.comment, d.comment].filter(Boolean).join("／");
        }
        const result = await publish(
          { ...draft, caseId: row.id },
          existing?.id || crypto.randomUUID(),
          true,
        );
        if (!result.ok) return result;
      }
      const { count } = await sql(
        "SELECT count(*) AS count FROM submissions WHERE status='待審'",
      ).first();
      return json({ ok: true, id, action, count });
    }
    if (
      post &&
      ((!muse && p !== "draft" && req.headers.get("origin") !== u.origin) ||
        req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
          "application/json")
    )
      return fail();
    if (!post && req.method !== "GET") return fail();
    let b = {},
      body = "";
    if (post) {
      body = await req.text();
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
    // Stateless link builder. No access to stored restaurants or user identity.
    if (post && !muse && p === "draft") {
      if (b.action === "edit" || b.action === "delete") {
        if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 150)
          return fail("請指定店名", 400);
        const params = new URLSearchParams({
          action: b.action,
          name: b.name.trim(),
        });
        if (b.action === "edit") {
          for (const [k, v] of Object.entries(b.changes || {})) {
            if (["cork", "glass"].includes(k)) {
              if (v !== null && (!Number.isSafeInteger(v) || v < 0))
                return fail("請確認費用", 400);
            } else if (
              ![
                "name",
                "branch",
                "branches",
                "address",
                "city",
                "district",
                "hours",
                "phone",
                "booking",
                "intro",
                "source",
              ].includes(k) ||
              typeof v !== "string" ||
              v.length > 240
            )
              return fail("欄位格式不符", 400);
            if (k === "source" && !sources.includes(v))
              return fail("請確認來源", 400);
            if (k === "booking" && v && !/^https:\/\//i.test(v))
              return fail("請確認訂位網址", 400);
            params.set(k === "name" ? "newName" : k, v ?? "");
          }
        }
        return json({
          reviewUrl: "https://dennyieat.iproom.com/manage#" + params,
        });
      }
      if (b.source === "推薦餐廳") b.source = "友善推薦";
      const params = new URLSearchParams();
      if (
        typeof b.name !== "string" ||
        !b.name.trim() ||
        Object.keys(b).some(
          (k) =>
            ![
              "name",
              "address",
              "phone",
              "city",
              "district",
              "booking",
              "intro",
              "hours",
              "categories",
              "branch",
              "branches",
              "glass",
              "cork",
              "source",
            ].includes(k),
        )
      )
        return fail("僅接受公開店家欄位", 400);
      for (const [k, v] of Object.entries(b)) {
        if (k === "categories") {
          if (!Array.isArray(v) || !v.every((x) => cats.includes(x)))
            return fail("請確認類別", 400);
          params.set(k, cats.filter((x) => v.includes(x)).join("、"));
          continue;
        }
        if (k === "booking" && v && !/^https:\/\//i.test(v))
          return fail("請確認訂位網址", 400);
        if (k === "intro" && Array.from(String(v)).length > 50)
          return fail("介紹最多 50 字", 400);
        if (k === "source" && !sources.includes(v))
          return fail("請確認來源", 400);
        if (k === "glass" || k === "cork") {
          if (!Number.isSafeInteger(v) || v < 0)
            return fail("費用須為非負整數", 400);
        } else if (typeof v !== "string" || v.length > 180 || /[\r\n]/.test(v))
          return fail("欄位格式不符", 400);
        params.set(k, String(v).trim());
      }
      const names = [
        ...new Set(
          b.name
            .split("、")
            .map((n) => n.trim())
            .filter(Boolean),
        ),
      ];
      if (
        !names.length ||
        names.length > 10 ||
        (names.length > 1 &&
          Object.keys(b).some((k) => !["name", "source"].includes(k)))
      )
        return fail("每次限十家，多家請只傳店名與來源", 400);
      params.set("name", names[0]);
      for (const next of names.slice(1)) params.append("next", next);
      if (names.length > 1 && !b.source) params.set("source", "友善推薦");
      const { items, partial } =
        names.length === 1
          ? await candidates(params, e.SEARCH_WEB).catch(() => ({
              items: [],
              partial: true,
            }))
          : { items: [], partial: false };
      const base = "https://dennyieat.iproom.com/recommend#muse?";
      const choices = items.map((item) => {
        const draft = new URLSearchParams(params);
        for (const k of [
          "address",
          "branch",
          "phone",
          "hours",
          "city",
          "district",
          "booking",
          "intro",
          "categories",
          "glass",
          "cork",
        ]) {
          const value = Array.isArray(item[k]) ? item[k].join("、") : item[k];
          if (value != null && value !== "" && !draft.has(k))
            draft.set(k, value);
        }
        if (!b.hours && item.hours) draft.set("autoHours", "1");
        return { ...item, reviewUrl: base + draft };
      });
      return json({
        candidates: choices,
        partial,
        attribution:
          "官網、官方社群、Google Maps 公開索引、食尚玩家、愛食記及食記。請以各筆來源連結為準。",
        reviewUrl:
          choices.length === 1 && !b.address
            ? choices[0].reviewUrl
            : base + params,
      });
    }
    const generation = (role) =>
      hash(
        role === "owner-code"
          ? JSON.stringify([e.ADMIN_PASSCODE, e.ADMIN_PASSWORD])
          : role === "admin"
            ? JSON.stringify([e.ADMIN_USER, e.ADMIN_PASSWORD])
            : String(e.PASSCODE).toLowerCase(),
      );
    if (!muse && post && p === "login") {
      const password = typeof b.password === "string" ? b.password : "";
      const friend =
        !!e.PASSCODE && password.toLowerCase() === e.PASSCODE.toLowerCase();
      const owner =
        !friend && !!e.ADMIN_PASSCODE && password === e.ADMIN_PASSCODE;
      const role = b.admin ? "admin" : owner ? "owner-code" : "friend";
      const key = "login:" + ip;
      const failures = await sql(
        "SELECT count FROM attempts WHERE ip=? AND expires>?",
        key,
        now,
      ).first();
      if (failures?.count >= 5)
        return fail("嘗試次數過多，請在 15 分鐘後再試", 429);
      if (
        b.admin
          ? !e.ADMIN_PASSWORD ||
            !e.ADMIN_USER ||
            b.user !== e.ADMIN_USER ||
            b.password !== e.ADMIN_PASSWORD
          : !owner && (b.ownerOnly || !friend)
      ) {
        await sql(
          "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=excluded.expires",
          key,
          now + 900000,
          now,
        ).run();
        return fail("驗證失敗，請重新輸入", 401);
      }
      if (role === "friend" && !validNick(b.nick))
        return fail("請填寫我的暱稱（必填，最多 60 字）", 400);
      if (role !== "friend")
        await sql("DELETE FROM attempts WHERE ip=?", key).run();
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
    const session = muse
      ? await authenticate(req, e, sql, p, body, b)
      : await sql("SELECT * FROM sessions WHERE token=?", token).first();
    if (
      !session ||
      (!muse && session.generation !== (await generation(session.role)))
    )
      return fail("請先通關", 401);
    const admin = session.role === "admin" || session.role === "owner-code";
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
        museReady: admin && configured(e),
        rows: rows.map(({ data, ...r }) => ({ ...JSON.parse(data), ...r })),
      });
    }
    if (post && p === "submissions") {
      if (!admin && !validNick(b.nick))
        return fail("請填寫我的暱稱（必填，最多 60 字）", 400);
      if (
        muse &&
        (!/^[a-zA-Z0-9_-]{8,100}$/.test(b.requestId || "") ||
          !["推薦", "補充", "錯誤回報"].includes(b.type || "推薦"))
      )
        return fail("請確認 requestId 和案件類型", 400);
      const id = muse
        ? await hash(JSON.stringify([session.actor, b.requestId]))
        : crypto.randomUUID();
      try {
        b = clean(b, false);
      } catch (err) {
        return fail(err.message, 400);
      }
      const added = await sql(
        "INSERT OR IGNORE INTO submissions(id,data) VALUES(?,?) RETURNING id",
        id,
        JSON.stringify(b),
      ).first();
      if (!added) {
        const prior = await sql(
          "SELECT data FROM submissions WHERE id=?",
          id,
        ).first();
        return prior?.data === JSON.stringify(b)
          ? json({ id })
          : fail("案件編號已使用", 409);
      }
      if (configured(e)) {
        const task = notify(e, sql, id);
        if (ctx) ctx.waitUntil(task);
        else await task;
      }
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
    if (!muse && !post && p === "admin/review-alerts") {
      const row = await sql(
        "SELECT last_checked FROM review_alerts WHERE id=1",
      ).first();
      return json({
        enabled: !!row,
        lastChecked: row?.last_checked ?? null,
        push: configured(e),
      });
    }
    if (!muse && post && p === "admin/delete") {
      if (!b.id || !Number.isInteger(b.version) || b.confirm !== true)
        return fail("請確認刪除", 400);
      const [_, removed] = await e.DB.batch([
        sql(
          "INSERT INTO audit_log(restaurant,previous) SELECT id,data FROM restaurants WHERE id=? AND version=?",
          b.id,
          b.version,
        ),
        sql(
          "DELETE FROM restaurants WHERE id=? AND version=?",
          b.id,
          b.version,
        ),
      ]);
      if (!(removed.meta?.changes ?? removed.changes))
        return fail("店家已變更或刪除，請重新整理", 409);
      return json({ deleted: true });
    }
    if (!muse && post && p === "admin/review-alerts") {
      if (b.revoke === true) {
        await sql("DELETE FROM review_alerts WHERE id=1").run();
        return json({ revoked: true });
      }
      const key = crypto.randomUUID() + crypto.randomUUID();
      await sql(
        "INSERT OR REPLACE INTO review_alerts(id,digest) VALUES(1,?)",
        await hash(key),
      ).run();
      return json({ key });
    }
    if (post && p === "admin/retry") {
      if (!configured(e)) return fail("MUSE 通知尚未設定", 503);
      return (await notify(e, sql, b.id))
        ? json({ id: b.id })
        : fail("無法重送，請確認案件狀態或稍後再試", 409);
    }
    if (!post && p === "admin/submissions")
      return json(
        (
          await sql(
            "SELECT s.*,n.sent,n.attempts,n.last_attempt FROM submissions s LEFT JOIN notifications n ON s.id=n.id WHERE s.status IN ('待審','暫存') ORDER BY s.rowid DESC",
          ).all()
        ).results,
      );
    if (post && p === "admin/decision" && ["拒絕", "暫存"].includes(b.status)) {
      const changed = await sql(
        "UPDATE submissions SET status=? WHERE id=? AND status IN ('待審','暫存') RETURNING id",
        b.status,
        b.id,
      ).first();
      if (!changed) return fail("案件已處理或不存在", 409);
      return json({});
    }
    if (post && p === "admin/save") {
      if (
        muse &&
        !b.caseId &&
        !b.id &&
        !/^[a-zA-Z0-9_-]{8,100}$/.test(b.requestId || "")
      )
        return fail("請提供 requestId", 400);
      const id =
        b.id ||
        (muse
          ? await hash(
              JSON.stringify([
                "restaurant",
                session.actor,
                b.caseId || b.requestId,
              ]),
            )
          : crypto.randomUUID());
      return publish(b, id);
    }
    return fail();
  },
};
