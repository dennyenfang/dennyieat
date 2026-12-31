// Match identity separately from individual facts. Missing fields never vote.
export const hasValue = (v) =>
  v != null && (Array.isArray(v) ? v.length > 0 : String(v).trim().length > 0);
export const key = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .replaceAll("臺", "台")
    .replaceAll("ㄧ", "一")
    .toLowerCase()
    .replace(/[\s.|｜•·・'’()（）\-–—_]/g, "");
export const street = (value) =>
  key(String(value || "").replace(/(\d)[-－](?=\d)/g, "$1之"))
    .replace(/^\d{3,6}/, "")
    .replace(/([區鄉鎮])[^路街段巷]{1,5}?[里村](?:\d+鄰)?/, "$1")
    .replace(
      /[一二三四五六七八九]段/g,
      (s) => "一二三四五六七八九".indexOf(s[0]) + 1 + "段",
    )
    .replace(/號(?!之).*$/, "號")
    .replaceAll("裏", "里");
export const tel = (v) =>
  String(v || "")
    .replace(/^\+886[\s-]*/, "0")
    .replace(/\D/g, "");
export function sameLocation(x, y) {
  if (x.branch && y.branch && key(x.branch) !== key(y.branch)) return false;
  const a = street(x.address),
    b = street(y.address);
  const phone = tel(x.phone);
  return (
    !!(a && b && a === b) ||
    (phone.length >= 9 &&
      phone === tel(y.phone) &&
      (!a || !b || a.slice(0, 6) === b.slice(0, 6)) &&
      (!x.branch || !y.branch || key(x.branch) === key(y.branch)))
  );
}
export function chooseFields(current, matches) {
  const fields = [
    "address",
    "city",
    "district",
    "phone",
    "hours",
    "booking",
    "intro",
    "categories",
    "cork",
    "glass",
    "feeNote",
  ];
  const patch = {},
    evidence = {};
  for (const k of fields) {
    if (hasValue(current[k])) continue;
    const candidates = matches
      .filter((x) => hasValue(x[k]))
      .sort((a, b) => (a.priority ?? 4) - (b.priority ?? 4));
    if (!candidates.length) continue;
    const value = (x) =>
      k === "phone"
        ? tel(x[k])
        : k === "address"
          ? street(x[k])
          : JSON.stringify(x[k]);
    const votes = (x) =>
      new Set(
        candidates
          .filter((y) => value(x) === value(y))
          .map((y) => y.host || y.url),
      ).size;
    const preferred = candidates.filter(
      (x) => x.priority === candidates[0].priority,
    );
    const winner = preferred.sort((a, b) => votes(b) - votes(a))[0];
    patch[k] = winner[k];
    evidence[k] = winner.url;
  }
  return { patch, evidence };
}
export function commonFields(items) {
  const out = {};
  if (items.length < 2) return out;
  for (const k of [
    "city",
    "district",
    "categories",
    "phone",
    "hours",
    "booking",
    "cork",
    "glass",
    "intro",
    "address",
  ]) {
    if (
      hasValue(items[0][k]) &&
      items.every((x) => JSON.stringify(x[k]) === JSON.stringify(items[0][k]))
    )
      out[k] = items[0][k];
  }
  return out;
}
