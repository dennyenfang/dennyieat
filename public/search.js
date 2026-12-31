import { street, sameLocation } from "./merge.js";
import { confirmInline } from "./confirm.js";
export const norm = (s) =>
  String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("臺", "台")
    .replace(/[\s·・()（）-]/g, "");
export async function lookup(name, branch = "") {
  const { webLookup, combine } = await import("./web-search.js");
  const pages = await webLookup(name, branch);
  const response = await fetch("/api/draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, ...(branch ? { branch } : {}) }),
  });
  if (!response.ok)
    return { partial: true, candidates: combine(name, branch, pages) };
  const result = await response.json();
  const more = result.candidates.flatMap((p) =>
    p.references.map((ref) => ({
      title: name + " " + branch,
      url: ref.url,
      schedule: p.hours,
      kind: p.categories,
      booking: p.booking,
      address: p.address,
      phone: p.phone,
      text: [
        p.address,
        p.phone,
        p.intro,
        branch,
        p.cork != null ? "開瓶費每瓶" + p.cork + "元" : "",
        p.glass != null ? "洗杯費每杯" + p.glass + "元" : "",
      ].join("\n"),
    })),
  );
  return { ...result, candidates: combine(name, branch, [...more, ...pages]) };
}
export function evidence(box, p, partial) {
  box.replaceChildren();
  const summary = document.createElement("p");
  summary.textContent = [
    "開瓶費 " + (p.cork == null ? "未查到" : p.cork + " 元／瓶"),
    "洗杯費 " + (p.glass == null ? "未查到" : p.glass + " 元／杯"),
  ]
    .filter(Boolean)
    .join(" · ");
  if (!p.references?.length) return;
  const links = document.createElement("details");
  const title = document.createElement("summary");
  title.textContent = "查看搜尋來源（" + p.references.length + "）";
  links.append(title, summary);
  box.append(links);
  for (const ref of p.references || []) {
    if (!ref.url.startsWith("https://")) continue;
    const a = document.createElement("a");
    a.href = ref.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = ref.label + " · " + new URL(ref.url).hostname;
    links.append(a, document.createElement("br"));
  }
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
    '<form><label>餐廳或店名<input required maxlength="120" placeholder="例如：鼎泰豐" enterkeyhint="search"></label><button class="primary">搜尋店家</button></form><div role="status"></div><div class="choices"></div><small>依序查官網、官方粉專、Google Maps 公開索引、食尚玩家、愛食記與食記。資料不同時優先採用同店 Google Maps。</small> <button type="button" class="manual">手動填寫</button>';
  f.before(area);
  const input = area.querySelector("input"),
    status = area.querySelector("[role=status]"),
    choices = area.querySelector(".choices");
  input.value = field("name").value;
  f.hidden = !input.value;
  let serial = 0,
    timer,
    partial = false;
  const open = () => {
    f.hidden = false;
    if (!f.dataset.selectedName) f.dataset.selectedName = input.value.trim();
    if (!field("name").value) field("name").value = input.value.trim();
    f.dispatchEvent(new Event("input"));
  };
  async function choose(p, anchor) {
    if (
      f.dataset.filled &&
      anchor &&
      !(await confirmInline(
        anchor,
        "更換候選店家會替換地址、電話、位置及營業時間和費用。",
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
      if (
        k !== "name" &&
        el.value &&
        !anchor &&
        !(k === "hours" && el.value === f.dataset.autoHours && data.hours)
      )
        continue;
      el.value = data[k] ?? "";
    }
    f.dataset.filled = "1";
    delete f.dataset.autoHours;
    f.dataset.selectedName = p.name;
    f.dataset.osm = p.osm || "";
    for (const el of f.querySelectorAll("[name=categories]"))
      el.checked =
        data.categories.includes(el.value) || (!anchor && el.checked);
    open();
    status.textContent = "已自動帶入店家資料。";
    choices.replaceChildren();
    evidence(choices, p, partial);
  }
  async function search() {
    clearTimeout(timer);
    const id = ++serial,
      q = input.value.trim();
    choices.replaceChildren();
    status.textContent = "";
    if (!norm(q)) return;
    if (field("name").value && norm(field("name").value) !== norm(q)) {
      for (const k of [
        "branch",
        "branches",
        "address",
        "city",
        "district",
        "intro",
        "phone",
        "booking",
        "hours",
        "glass",
        "cork",
      ])
        field(k).value = "";
      for (const el of f.querySelectorAll("[name=categories]"))
        el.checked = false;
      field("name").value = q;
      delete f.dataset.filled;
      delete f.dataset.osm;
    }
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
    status.textContent = "正在查詢店家、營業時間及兩項酒類費用…";
    try {
      const same = norm(q) === norm(field("name").value);
      const result = await lookup(q, same ? field("branch").value : "");
      if (id !== serial) return;
      partial = result.partial;
      const found = result.candidates;
      const stored = known.filter(
        (r) =>
          [r.name, r.name + r.branch].some((s) => norm(s) === norm(q)) &&
          (!field("branch").value ||
            norm(field("branch").value) === norm(r.branch)),
      );
      if (stored.length === 1) {
        const r = stored[0];
        const samePlace = found.find((p) => sameLocation(r, p));
        if (!found.length) found.push({ ...r, references: [] });
        if (samePlace)
          for (const k of [
            "phone",
            "cork",
            "glass",
            "hours",
            "booking",
            "intro",
            "branch",
            "city",
            "district",
          ])
            if (samePlace[k] == null || samePlace[k] === "")
              samePlace[k] = r[k];
      }
      const addr = same ? street(field("address").value) : "";
      const matched = addr
        ? found.filter((p) => street(p.address) === addr)
        : found;
      if (matched.length === 1 && (!f.dataset.filled || same)) {
        await choose(matched[0]);
        return;
      }
      if (!found.length) {
        status.textContent = partial
          ? "部分來源暫時無法查詢，保留店名即可送出。"
          : "尚無相符資料，保留店名即可送出。";
        open();
      } else status.textContent = "請點選正確的分店，或只用店名送出。";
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
    if (norm(input.value).length >= 2) timer = setTimeout(search, 1400);
  };
  area.querySelector(".manual").onclick = () => {
    serial++;
    clearTimeout(timer);
    open();
    choices.replaceChildren();
    status.textContent = "可直接編輯下方資料。";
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
