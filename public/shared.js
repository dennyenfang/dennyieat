export const cats = "餐廳 小吃 中式 日式 西式 異國料理 無菜單 私廚 其他".split(
  " ",
);
export function feeLabels(r) {
  return [
    r.cork === 0
      ? "免開瓶費"
      : r.cork > 0
        ? (r.cork <= 300 ? "低" : "") + "開瓶費 $" + r.cork + "／瓶"
        : "開瓶費　—",
    r.glass === 0
      ? "免洗杯費"
      : r.glass > 0
        ? "洗杯費 $" + r.glass + "／杯"
        : "洗杯費　—",
  ];
}
export function fees(r) {
  return feeLabels(r).filter((_, i) =>
    i === 0 ? r.cork != null : r.glass > 0,
  );
}
export function fee(v) {
  if (v == null || v === "") return null;
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(+v))
    throw Error("費用請填非負整數");
  return +v;
}
export const sources = ["丹尼親訪", "友善推薦"];
export function branchTags(...values) {
  const seen = new Set();
  return values
    .flatMap((value) => String(value ?? "").split(/[、,，;；\n]/))
    .map((s) => s.trim())
    .filter((s) => {
      const key = s
        .normalize("NFKC")
        .replaceAll("臺", "台")
        .replace(/\s/g, "")
        .toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
export function otherBranches(main, ...values) {
  const tags = branchTags(main, ...values);
  return tags.slice(branchTags(main).length).join("、");
}
