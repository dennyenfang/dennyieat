const norm = (s) =>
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
function suggestion(p) {
  const category = {
    italian: "西式",
    japanese: "日式",
    chinese: "中式",
    french: "西式",
    american: "西式",
    sushi: "日式",
  }[p.cuisine];
  const categories = [
    p.kind === "restaurant" ? "餐廳" : p.kind === "fast_food" ? "小吃" : "其他",
  ];
  if (typeof category === "string") categories.push(category);
  const address = p.address || "";
  const city = p.city || address.match(/[\u4e00-\u9fff]{2}[縣市]/)?.[0] || "";
  const district =
    p.district ||
    address.split(/[縣市]/)[1]?.match(/^.{1,3}?[區鄉鎮市]/)?.[0] ||
    "";
  const query = p.lat && p.lng ? p.lat + "," + p.lng : p.name + address;
  return {
    ...p,
    city,
    district,
    categories,
    map:
      "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(query),
  };
}
export function setupSearch(f, rows, admin) {
  const field = (k) => f.elements.namedItem(k);
  const area = document.createElement("section");
  area.className = "lookup";
  area.innerHTML =
    '<form><label>餐廳或店名<input required maxlength="120" placeholder="例如：鼎泰豐" enterkeyhint="search"></label><button class="primary">搜尋店家</button></form><div role="status"></div><div class="choices"></div><small>資料來源 © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap 貢獻者</a> · <a href="/places/index.json">公開索引</a></small> <button type="button" class="manual">手動填寫</button>';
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
    if (!field("name").value) field("name").value = input.value.trim();
    f.dispatchEvent(new Event("input"));
  };
  function choose(p) {
    if (
      f.dataset.osm &&
      f.dataset.osm !== p.osm &&
      !confirm("更換候選店家會替換地址、電話、位置及營業時間，請重新核對費用。")
    )
      return;
    const data = suggestion(p);
    for (const k of [
      "name",
      "branch",
      "city",
      "district",
      "address",
      "phone",
      "hours",
      "lat",
      "lng",
      "map",
    ]) {
      const el = field(k);
      if (!el) continue;
      if (k !== "name" && !f.dataset.osm && el.value) continue;
      el.value = data[k] ?? "";
    }
    f.dataset.osm = p.osm;
    for (const el of f.querySelectorAll("[name=categories]"))
      el.checked = data.categories.includes(el.value);
    open();
    status.textContent =
      "已帶入店家資料，請核對分店、開瓶費及洗杯費。查不到的欄位已留白。";
    choices.replaceChildren();
    const link = document.createElement("a");
    link.href =
      "https://www.openstreetmap.org/" +
      { n: "node", w: "way", r: "relation" }[p.osm[0]] +
      "/" +
      p.osm.slice(1);
    link.target = "_blank";
    link.textContent = "查看地圖原始資料";
    choices.append(link);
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
      const found = await lookup(q);
      if (id !== serial) return;
      if (known.length)
        status.textContent = "請先核對已收錄的品牌。其他分店請選擇補充。";
      else if (
        found.length === 1 &&
        !f.dataset.osm &&
        !field("branch").value &&
        !field("address").value &&
        (!field("name").value || norm(q) === norm(field("name").value))
      ) {
        choose(found[0]);
        return;
      } else
        status.textContent = found.length
          ? "請選擇正確的店家與分店。"
          : "沒有找到相符店家，可直接填寫或換個關鍵字。";
      if (!found.length && !known.length) open();
      for (const p of found) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = [
          p.name,
          p.branch,
          p.address || p.city + p.district,
          p.phone ||
            (!p.address && p.lat
              ? p.lat.toFixed(4) + ", " + p.lng.toFixed(4)
              : ""),
        ]
          .filter(Boolean)
          .join(" · ");
        el.onclick = () => choose(p);
        choices.append(el);
      }
    } catch {
      if (id === serial) {
        status.textContent = "搜尋暫時無法使用，已保留輸入內容，可手動完成。";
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
