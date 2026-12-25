export const cats = "餐廳 小吃 中式 日式 西式 異國料理 無菜單 私廚 其他".split(
  " ",
);
export function fees(r) {
  return [
    r.cork === 0
      ? "免開瓶費"
      : r.cork > 0
        ? (r.cork <= 300 ? "低" : "") + "開瓶費 $" + r.cork + "／瓶"
        : "",
    r.glass > 0 ? "洗杯費 $" + r.glass + "／杯" : "",
  ].filter(Boolean);
}
export function fee(v) {
  if (v == null || v === "") return null;
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(+v))
    throw Error("費用請填非負整數");
  return +v;
}
export const sources = ["丹尼親訪", "友善推薦"];
