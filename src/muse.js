const utf8 = new TextEncoder();
const valid = (s) => /^[a-zA-Z0-9_:.@-]{1,160}$/.test(s || "");
const key = (secret) =>
  crypto.subtle.importKey(
    "raw",
    utf8.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
function canonical(method, url, actor, time, nonce, body) {
  return utf8.encode(
    ["dennyieat-v1", method, url, actor, time, nonce, body].join("\n"),
  );
}
// Server-only helper. Derive actor from a verified MUSE session.
export async function signedRequest(
  url,
  actor,
  secret,
  payload,
  time = Date.now(),
) {
  const method = payload === undefined ? "GET" : "POST",
    body = JSON.stringify(payload) ?? "",
    nonce = crypto.randomUUID();
  const signature = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    canonical(method, String(new URL(url)), actor, time, nonce, body),
  );
  return new Request(url, {
    method,
    redirect: "error",
    body: body || undefined,
    headers: {
      "content-type": "application/json",
      "x-muse-actor": actor,
      "x-muse-time": String(time),
      "x-muse-nonce": nonce,
      "x-muse-signature": btoa(
        String.fromCharCode(...new Uint8Array(signature)),
      ),
    },
  });
}
export async function authenticate(req, env, sql, path, body, data) {
  const h = (k) => req.headers.get("x-muse-" + k);
  const actor = h("actor"),
    time = h("time"),
    nonce = h("nonce"),
    now = Date.now();
  if (
    !valid(actor) ||
    !valid(nonce) ||
    !/^\d{13}$/.test(time) ||
    Math.abs(now - Number(time)) > 300000 ||
    req.headers.has("cookie")
  )
    return;
  const admin = actor === env.MUSE_ADMIN_ID;
  const secret = admin ? env.MUSE_ADMIN_SECRET : env.MUSE_FRIEND_SECRET;
  if (
    !secret ||
    secret.length < 32 ||
    env.MUSE_ADMIN_SECRET === env.MUSE_FRIEND_SECRET
  )
    return;
  const action = req.method + " " + path;
  if (
    action !== "POST submissions" &&
    (!admin ||
      ![
        "GET restaurants",
        "GET admin/submissions",
        "POST admin/save",
        "POST admin/decision",
        "POST admin/retry",
      ].includes(action))
  )
    return;
  try {
    const signature = Uint8Array.from(atob(h("signature") || ""), (c) =>
      c.charCodeAt(0),
    );
    if (
      !(await crypto.subtle.verify(
        "HMAC",
        await key(secret),
        signature,
        canonical(req.method, req.url, actor, time, nonce, body),
      ))
    )
      return;
  } catch {
    return;
  }
  const resource = data.caseId || data.id || data.requestId || "";
  if (resource && !valid(resource)) return;
  const inserted = await sql(
    "INSERT OR IGNORE INTO muse_requests(nonce,actor,action,resource,expires) VALUES(?,?,?,?,?) RETURNING nonce",
    nonce,
    actor,
    action,
    resource,
    Number(time) + 300000,
  ).first();
  if (!inserted) return;
  return { actor, role: admin ? "admin" : "friend" };
}
export function configured(env) {
  return !!(
    env.MUSE_ADMIN_ID &&
    env.MUSE_NOTIFY_URL?.startsWith("https://") &&
    env.MUSE_NOTIFY_SECRET?.length >= 32 &&
    ![env.MUSE_ADMIN_SECRET, env.MUSE_FRIEND_SECRET].includes(
      env.MUSE_NOTIFY_SECRET,
    )
  );
}
export async function notify(env, sql, id) {
  if (!configured(env)) return false;
  const now = Date.now();
  const claimed = await sql(
    "UPDATE notifications SET lease=?,attempts=attempts+1,last_attempt=CURRENT_TIMESTAMP WHERE id=? AND sent=0 AND lease<=? AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND status IN ('待審','暫存')) RETURNING attempts",
    now + 30000,
    id,
    now,
    id,
  ).first();
  if (!claimed) return false;
  let sent = false;
  try {
    const { data } = await sql(
      "SELECT data FROM submissions WHERE id=?",
      id,
    ).first();
    const { name, type } = JSON.parse(data);
    const request = await signedRequest(
      env.MUSE_NOTIFY_URL,
      env.MUSE_ADMIN_ID,
      env.MUSE_NOTIFY_SECRET,
      {
        id,
        type: type || "推薦",
        name,
        review: "https://dennyieat.iproom.com/admin#" + id,
      },
    );
    const response = await fetch(request, {
      signal: AbortSignal.timeout(8000),
    });
    sent = response.ok && (await response.json()).id === id;
  } catch {
    /* Keep the case available for manual retry. */
  }
  await sql(
    "UPDATE notifications SET sent=?,lease=0 WHERE id=? AND attempts=?",
    Number(sent),
    id,
    claimed.attempts,
  ).run();
  return sent;
}
