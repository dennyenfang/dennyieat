import { confirmInline } from "./confirm.js";
export const norm = (s) =>
  String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("臺", "台")
    .replace(/[\s·・()（）-]/g, "");
let index;
const parts = new Map();
async function load(key) {
  const res = await fetch("/places/" + key + ".json");
  if (!res.ok) throw Error();
  return res.json();
}
export async function lookup(name) {
  const q = norm(name);
  if (!q) return [];
  index ??= await load("index");
  const hits = [];
  index.forEach(([title, alias, branch], i) => {
    const a = norm(title),
      b = norm(alias),
      c = a + norm(branch);
    const rank =
      a === q || c === q
        ? 0
        : a.startsWith(q)
          ? 1
          : c.includes(q) || b === q
            ? 2
            : b.includes(q)
              ? 3
              : a.length >= 2 && q.startsWith(a)
                ? 4
                : 5;
    if (rank < 5) hits.push({ i, rank, len: a.length });
  });
  hits.sort((a, b) => a.rank - b.rank || a.len - b.len);
  const top = hits.slice(0, 40);
  const pages = [...new Set(top.map((x) => Math.floor(x.i / 1000)))];
  await Promise.all(
    pages.map(async (k) => {
      if (!parts.has(k)) parts.set(k, await load(k));
    }),
  );
  const results = top.map(({ i }) => parts.get(Math.floor(i / 1000))[i % 1000]);
  return results
    .sort(
      (a, b) =>
        Number(norm(b.name + b.branch + b.address).includes(q)) -
        Number(norm(a.name + a.branch + a.address).includes(q)),
    )
    .slice(0, 15);
}
export function suggestion(p) {
  const tags = new Set(p.categories || []);
  const styles = (p.cuisine || "")
    .toLowerCase()
    .split(/[;,]/)
    .map((x) => x.trim());
  if (p.kind === "restaurant") tags.add("餐廳");
  if (["fast_food", "food_court"].includes(p.kind)) tags.add("小吃");
  const rules = [
    [
      "日式",
      /^(japanese|sushi|ramen|udon|teppanyaki|yakitori|izakaya|soba)$/,
      /日式|日料|壽司|拉麵|居酒屋|日本料理/,
    ],
    [
      "中式",
      /^(chinese|taiwanese|cantonese|dim_sum|sichuan|shanghai|hakka)$/,
      /中式|粵菜|川菜|台菜|臺菜|客家菜|港式|江浙菜/,
    ],
    [
      "西式",
      /^(italian|american|french|pizza|burger|steak_house|steak|german|spanish|european|pasta)$/,
      /西餐|西式|義大利|義式|牛排|法式|美式/,
    ],
    [
      "異國料理",
      /^(korean|thai|vietnamese|indian|mexican|indonesian|turkish|malaysian|middle_eastern)$/,
      /韓式|泰式|越式|越南料理|印度料理|墨西哥料理/,
    ],
    ["無菜單", /^omakase$/, /無菜單/],
    ["私廚", /^private_kitchen$/, /私廚/],
    ["小吃", /^street_food$/, /小吃|鹽酥雞|鹹酥雞|滷肉飯|蚵仔煎/],
  ];
  for (const [type, pattern, byName] of rules)
    if (styles.some((s) => pattern.test(s)) || byName.test(p.name))
      tags.add(type);
  if (!tags.size && p.kind) tags.add("其他");
  const categories = [...tags];
  const address = p.address || "";
  const city = p.city || address.match(/[\u4e00-\u9fff]{2}[縣市]/)?.[0] || "";
  const district =
    p.district ||
    address.split(/[縣市]/)[1]?.match(/^.{1,3}?[區鄉鎮市]/)?.[0] ||
    "";
  const area = city + district;
  let full = address;
  if (area && address && !norm(address).includes(norm(area))) {
    const zip = address.match(/^\d{3,6}/)?.[0] || "";
    let road = address.slice(zip.length);
    for (const prefix of [city, district])
      if (prefix && norm(road).startsWith(norm(prefix)))
        road = road.slice(prefix.length);
    if (!/^[一-龥]{2}[縣市]/.test(road)) full = zip + area + road;
  }
  return { ...p, city, district, address: full, categories };
}
export function setupSearch(f, rows, admin) {
  const field = (k) => f.elements.namedItem(k);
  const area = document.createElement("section");
  area.className = "lookup";
  area.innerHTML =
    '<form><label>餐廳或店名<input required maxlength="120" placeholder="例如：鼎泰豐" enterkeyhint="search"></label><button class="primary">搜尋店家</button></form><div role="status"></div><div class="choices"></div><small>資料來源 © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap 貢獻者</a> · <a href="https://data.gov.tw/dataset/7441" target="_blank">內政部國土測繪中心</a></small> <button type="button" class="manual">手動填寫</button>';
  f.before(area);
  const input = area.querySelector("input"),
    status = area.querySelector("[role=status]"),
    choices = area.querySelector(".choices");
  input.value = field("name").value;
  f.hidden = !input.value;
  let serial = 0,
    timer;
  const open = () => {
    f.hidden = false;
    if (!f.dataset.selectedName) f.dataset.selectedName = input.value.trim();
    if (!field("name").value) field("name").value = input.value.trim();
    f.dispatchEvent(new Event("input"));
  };
  async function choose(p, anchor) {
    if (
      f.dataset.osm &&
      f.dataset.osm !== p.osm &&
      !(await confirmInline(
        anchor,
        "更換候選店家會替換地址、電話、位置及營業時間，請重新核對費用。",
        "確認更換",
        f,
      ))
    )
      return;
    const data = suggestion(p);
    for (const k of [
      "name",
      "branch",
      "city",
      "district",
      "address",
      "booking",
      "intro",
      "cork",
      "glass",
      "phone",
      "hours",
    ]) {
      const el = field(k);
      if (!el) continue;
      if (k !== "name" && !f.dataset.osm && el.value) continue;
      el.value = data[k] ?? "";
    }
    f.place = { lat: p.lat, lng: p.lng, address: data.address };
    f.dataset.selectedName = p.name;
    f.dataset.osm = p.osm || "";
    for (const el of f.querySelectorAll("[name=categories]"))
      el.checked = data.categories.includes(el.value);
    open();
    status.textContent =
      "已帶入店家資料，請核對分店、開瓶費及洗杯費。查不到的欄位已留白。";
    choices.replaceChildren();
    if (!p.osm) return;
    const link = document.createElement("a");
    link.href =
      "https://www.openstreetmap.org/" +
      { n: "node", w: "way", r: "relation" }[p.osm[0]] +
      "/" +
      p.osm.slice(1);
    link.target = "_blank";
    link.textContent = "查看地圖原始資料";
    const summary = document.createElement("p");
    summary.textContent = [
      p.name,
      p.branch,
      data.address || data.city + data.district,
      p.phone,
    ]
      .filter(Boolean)
      .join(" · ");
    choices.append(summary, link);
  }
  async function search() {
    clearTimeout(timer);
    const id = ++serial,
      q = input.value.trim();
    choices.replaceChildren();
    status.textContent = "";
    if (!norm(q)) return;
    if (admin && q.includes("、")) {
      const names = [
        ...new Set(
          q
            .split("、")
            .map((n) => n.trim())
            .filter(Boolean),
        ),
      ];
      if (names.length > 10) {
        status.textContent = "一次最多十家。";
        return;
      }
      status.textContent = "多家店會逐家搜尋，確認後才發布。";
      const batch = document.createElement("button");
      batch.textContent = "逐家加入友善推薦（" + names.length + " 家）";
      batch.onclick = () => {
        const params = new URLSearchParams({
          name: names[0],
          source: "友善推薦",
        });
        for (const n of names.slice(1)) params.append("next", n);
        location.assign("/recommend#muse?" + params);
        if (location.pathname === "/recommend") location.reload();
      };
      choices.append(batch);
      return;
    }
    const known = rows.filter(
      (r) =>
        norm(r.name) &&
        [
          norm(r.name),
          norm(r.name + r.branch),
          ...(r.branches || "")
            .split("、")
            .filter(Boolean)
            .map((b) => norm(r.name + b)),
        ].some((n) => n.includes(norm(q)) || norm(q).startsWith(n)),
    );
    for (const r of known.slice(0, 6)) {
      const a = document.createElement("a");
      a.href = "/recommend?id=" + encodeURIComponent(r.id);
      a.textContent =
        "已收錄 · " +
        r.name +
        " " +
        [r.branch, r.branches].filter(Boolean).join("、") +
        " " +
        r.address +
        " → " +
        (admin ? "編輯" : "補充或回報");
      choices.append(a);
    }
    status.textContent = "搜尋中…";
    try {
      const selected = /^(\d{1,5})-([nwr]\d+)$/.exec(f.dataset.place || "");
      delete f.dataset.place;
      if (selected) {
        const i = Number(selected[1]);
        const page = await load(Math.floor(i / 1000)).catch(() => []);
        if (id !== serial) return;
        const p = page[i % 1000];
        if (
          p?.osm === selected[2] &&
          norm(p.name + p.branch).startsWith(norm(q))
        ) {
          await choose(p);
          return;
        }
      }
      if (f.dataset.museDraft && norm(q) === norm(field("name").value)) {
        const exact = known.filter(
          (r) =>
            [r.name, r.name + r.branch].some((n) => norm(n) === norm(q)) &&
            (!field("branch").value ||
              norm(field("branch").value) === norm(r.branch)) &&
            (!field("address").value ||
              norm(field("address").value) === norm(r.address)),
        );
        if (exact.length === 1) {
          await choose(exact[0]);
          status.textContent =
            "這家店已收錄，已帶入原有資料。可直接確認或補充資訊。";
          return;
        }
      }
      const found = await lookup(q);
      if (id !== serial) return;
      if (known.length)
        status.textContent = "請先核對已收錄的品牌。其他分店請選擇補充。";
      else if (
        found.length === 1 &&
        (!f.dataset.museDraft ||
          [found[0].name, found[0].name + found[0].branch].some(
            (n) => norm(n) === norm(q),
          )) &&
        !f.dataset.osm &&
        (!field("branch").value ||
          norm(found[0].branch + found[0].name).includes(
            norm(field("branch").value),
          )) &&
        (!field("name").value || norm(q) === norm(field("name").value))
      ) {
        choose(found[0]);
        return;
      } else
        status.textContent = found.length
          ? "請選擇正確的店家與分店。"
          : "找不到相符店家，已保留店名，可直接送出。";
      if (!found.length && !known.length) open();
      for (const p of found) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = [
          p.name,
          p.branch,
          suggestion(p).address || p.city + p.district,
          p.phone,
        ]
          .filter(Boolean)
          .join(" · ");
        el.onclick = () => choose(p, el);
        choices.append(el);
      }
    } catch {
      if (id === serial) {
        status.textContent = "搜尋暫時無法使用，已保留店名，可直接送出。";
        open();
      }
    }
  }
  area.querySelector("form").onsubmit = (ev) => {
    ev.preventDefault();
    search();
  };
  input.oninput = () => {
    serial++;
    clearTimeout(timer);
    choices.replaceChildren();
    status.textContent = "";
    if (norm(input.value).length >= 2) timer = setTimeout(search, 600);
  };
  area.querySelector(".manual").onclick = () => {
    serial++;
    clearTimeout(timer);
    open();
    choices.replaceChildren();
    status.textContent = "請核對下方資料。";
  };
  f.addEventListener("input", () => {
    if (!input.value && field("name").value) {
      input.value = field("name").value;
      open();
      search();
    }
  });
  if (input.value) search();
}
