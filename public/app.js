import { confirmInline } from "./confirm.js";
import { branchTags, otherBranches } from "./shared.js";
import { setupSearch, lookup, evidence } from "./search.js";
import { cats, fees, feeLabels, sources } from "/shared.js";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;")
      .replaceAll(">", "&gt;");
const path = location.pathname,
  management = path === "/admin",
  fav = JSON.parse(localStorage.fav || "[]");
let rows, admin;
navigator.serviceWorker?.register("/sw.js");
async function api(p, b) {
  const res = await fetch(
    "/api/" + p,
    b
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(b),
        }
      : {},
  );
  if (res.status === 401 && p !== "login") {
    gate();
    throw new Error("請先通關");
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function bind(selector, fn, event = "onclick") {
  const el = $(selector);
  if (el)
    el[event] = async (ev) => {
      ev.preventDefault();
      try {
        await fn(ev);
      } catch (e) {
        alert(e.message);
      }
    };
}
const nickKey = "dennyieat.friendNickname";
function rememberNick(value) {
  const nick = value.trim();
  if (nick) localStorage.setItem(nickKey, nick);
  else localStorage.removeItem(nickKey);
}
function gate() {
  main.innerHTML = `<form class="gate"><img src="/seal.svg" width="94" alt="丹尼老饕方印"><h1>丹尼老饕</h1><em>Denny’s Gourmet</em><p>◇　${management ? "管理後台" : "丹尼的私房餐廳指南"}　◇</p><input required type="password" name="password" placeholder="${management ? "請輸入管理通關碼" : "請輸入通關碼"}"><button class="primary">${management ? "登入" : "進入餐廳指南　→"}</button></form>`;
  if (path === "/manage" || path === "/alert-key")
    $(".gate p").textContent = "請使用丹尼管理通關碼";
  if (!management && path !== "/manage" && path !== "/alert-key") {
    $(".gate .primary").insertAdjacentHTML(
      "beforebegin",
      '<input id="friendNick" aria-label="我的暱稱" autocomplete="nickname" maxlength="60" placeholder="我的暱稱（必填）"><small>推薦時自動帶入，僅管理者可見。管理者免填。</small>',
    );
    $("#friendNick").value = localStorage.getItem(nickKey) || "";
  }
  bind(
    ".gate",
    async (ev) => {
      const nickname = $("#friendNick")?.value.trim();
      const result = await api("login", {
        ...Object.fromEntries(new FormData(ev.target)),
        nick: nickname,
        ownerOnly: management || path === "/manage" || path === "/alert-key",
      });
      if (result.role === "friend" && nickname) rememberNick(nickname);
      location.reload();
    },
    "onsubmit",
  );
}
const star = (r) =>
  `<button aria-label="切換收藏" data-star="${r.id}">${fav.includes(r.id) ? "♥" : "♡"}</button>`;
const branches = (r) =>
  branchTags(r.branch, r.branches)
    .map(
      (name, i) =>
        '<span class="branch">' +
        esc(name) +
        (i === 0 && r.branch ? "<small>主店</small>" : "") +
        "</span>",
    )
    .join(" ");
const tags = (r) =>
  feeLabels(r)
    .map((s) => '<span class="chip">' + s + "</span>")
    .join("");
const info = (r) =>
  esc(
    [r.city + r.district, ...r.categories, r.source]
      .filter(Boolean)
      .join(" · "),
  );
const opt = (a, title) =>
  '<option value="">' +
  title +
  "</option>" +
  a.map((v) => "<option>" + esc(v) + "</option>").join("");
function list() {
  const mine = path === "/favorites";
  main.innerHTML += `<h1>${mine ? "我的收藏" : "餐廳清單"}</h1><form id="filter"><input type="search" name="q" placeholder="搜尋餐廳、分店或地址"><div class="filters"><select name="city">${opt([...new Set(rows.map((r) => r.city).filter(Boolean))], "全台縣市")}</select><select name="district"></select><select name="source">${opt(sources, "全部來源")}</select><select name="fee">${opt(["免開瓶費", "低開瓶費", "洗杯費"], "酒類費用")}</select></div><details><summary>餐飲類別（可複選）</summary>${checks([])}</details></form><div class="actions"><button id="reset">清除條件</button><small id="count"></small></div><div id="results"></div>`;
  const f = $("#filter"),
    key = "filters" + path,
    state = JSON.parse(sessionStorage[key] || "{}");
  let pos;
  function area() {
    f.district.innerHTML = opt(
      [
        ...new Set(
          rows
            .filter((r) => r.city === f.city.value)
            .map((r) => r.district)
            .filter(Boolean),
        ),
      ],
      "行政區",
    );
  }
  f.city.value = state.city || "";
  area();
  for (const el of f.elements)
    if (el.type === "checkbox")
      el.checked = state.categories?.includes(el.value);
    else el.value = state[el.name] || "";
  function draw() {
    const b = read(f);
    sessionStorage[key] = JSON.stringify(b);
    const a = rows.filter(
      (r) =>
        (!mine || fav.includes(r.id)) &&
        [r.name, r.branch, r.branches || "", r.address]
          .join(" ")
          .toLowerCase()
          .includes(b.q.trim().toLowerCase()) &&
        ["city", "district", "source"].every((k) => !b[k] || r[k] === b[k]) &&
        (!b.fee || fees(r).some((t) => t.startsWith(b.fee))) &&
        (!b.categories.length ||
          r.categories.some((c) => b.categories.includes(c))),
    );
    if (pos)
      for (const r of a)
        r.distance =
          r.lat && r.lng
            ? 111 *
              Math.hypot(
                pos.latitude - r.lat,
                (pos.longitude - r.lng) *
                  Math.cos((pos.latitude * Math.PI) / 180),
              )
            : Infinity;
    if (pos) a.sort((x, y) => x.distance - y.distance);
    $("#count").textContent =
      "共 " + a.length + " 家 · " + (pos ? "距離由近到遠" : "最新加入優先");
    $("#results").innerHTML =
      a
        .map(
          (r) =>
            `<div class="row"><a href="/restaurant/${r.id}"><strong>${esc(r.name)}</strong> ${branches(r)}<div class="sub">${info(r)} ${Number.isFinite(r.distance) ? r.distance.toFixed(1) + " 公里" : ""}</div>${tags(r)}</a>${star(r)}</div>`,
        )
        .join("") || "<p>目前沒有符合條件的餐廳。</p>";
  }
  f.oninput = (e) => {
    if (e.target === f.city) area();
    draw();
  };
  f.onsubmit = (e) => e.preventDefault();
  bind("#reset", () => {
    f.reset();
    area();
    draw();
  });
  draw();
  window.redraw = draw;
  if (document.referrer.startsWith(location.origin + "/restaurant/"))
    scrollTo(0, +sessionStorage["y" + path] || 0);
  window.onpagehide = () => {
    sessionStorage["y" + path] = scrollY;
  };
  navigator.geolocation?.getCurrentPosition(
    (p) => {
      pos = p.coords;
      draw();
    },
    () => {},
    { timeout: 5000 },
  );
}
function addressLink(address) {
  if (!address?.trim()) return "";
  return (
    '<p><a class="addressLink" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&amp;query=' +
    encodeURIComponent(address.trim()) +
    '">' +
    esc(address) +
    "</a></p>"
  );
}

function deleteControl(container, r, before) {
  const button = document.createElement("button");
  button.className = "deleteRestaurant";
  button.textContent = before ? "刪除" : "刪除餐廳";
  container.insertBefore(button, before || null);
  button.onclick = async () => {
    const names = branchTags(r.branch, r.branches).join("、");
    const ok = await confirmInline(
      button,
      "確定刪除「" +
        r.name +
        "」" +
        (names ? "（" + names + "）" : "") +
        "？整個品牌及所有分店標籤會從清單移除，無法用恢復上架找回。只移除一間分店請改用編輯。",
      "確認刪除整個品牌",
    );
    if (!ok) return;
    button.disabled = true;
    try {
      await api("admin/delete", {
        id: r.id,
        version: r.version,
        confirm: true,
      });
      localStorage.fav = JSON.stringify(fav.filter((id) => id !== r.id));
      location.replace(management ? "/admin" : "/");
    } catch (err) {
      button.disabled = false;
      const note = document.createElement("p");
      note.textContent = err.message;
      container.append(note);
    }
  };
}
function manageFromMuse() {
  const params = new URLSearchParams(location.hash.slice(1));
  const action = params.get("action"),
    name = params.get("name")?.trim();
  const box = $("#editor");
  if (!name || !["edit", "delete"].includes(action)) {
    box.textContent = "請從 Muse 開啟店家管理連結。";
    return;
  }
  const norm = (x) =>
    x.normalize("NFKC").replace(/臺/g, "台").replace(/\s/g, "").toLowerCase();
  const candidates = rows.filter((r) =>
    [r.name, ...branchTags(r.branch, r.branches).map((b) => r.name + b)].some(
      (t) => norm(t).includes(norm(name)),
    ),
  );
  const title = document.createElement("h2");
  title.textContent =
    (action === "delete" ? "刪除" : "修改") + "餐廳 · " + name;
  box.append(title);
  if (!candidates.length) {
    box.append("找不到符合的餐廳，請核對店名。");
    return;
  }
  for (const r of candidates) {
    const row = document.createElement("article");
    row.className = "row";
    const label = document.createElement("strong");
    label.textContent = [
      r.name,
      r.branch,
      r.branches,
      r.address,
      r.active ? "" : "已下架",
    ]
      .filter(Boolean)
      .join(" · ");
    row.append(label);
    box.append(row);
    if (action === "delete") {
      deleteControl(row, r);
      continue;
    }
    const button = document.createElement("button");
    button.textContent = "核對修改內容";
    row.append(button);
    button.onclick = () => {
      editor(r);
      const f = $("#edit");
      const summary = document.createElement("section");
      summary.className = "muse";
      summary.textContent = "Muse 修改草稿，尚未發布";
      for (const k of [
        "newName",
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
        "cork",
        "glass",
      ]) {
        if (!params.has(k)) continue;
        const field = k === "newName" ? "name" : k,
          el = f.elements.namedItem(field),
          value = params.get(k);
        if (!el || el.value === value) continue;
        if (field === "source" && !sources.includes(value)) continue;
        const note = document.createElement("p");
        note.textContent =
          (labels[field] || "來源") +
          "　" +
          (el.value || "空白") +
          " → " +
          (value || "空白");
        summary.append(note);
        el.value = value;
      }
      f.before(summary);
      f.dispatchEvent(new Event("input"));
    };
  }
}
function detail(r) {
  if (!r) {
    main.innerHTML += "<p>店家已下架或無法瀏覽。</p>";
    return;
  }
  const url = location.origin + path;
  main.innerHTML += `<a href="/" id="back">← 返回清單</a><article>${r.photo ? '<img class="photo" alt="店家照片" src="/api/photo/' + r.id + '">' : ""}<h1>${esc(r.name)}</h1><div>${branches(r)}</div>${r.branches ? "<small>以下資訊與酒類費用以主要分店為準</small><br>" : ""}${info(r)}${r.osm ? '<p><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap 貢獻者</a></p>' : ""}<p>${tags(r)}</p>${esc(r.intro)}${addressLink(r.address)}${esc(r.hours)}<div class="actions">${r.phone ? '<a class="btn" href="tel:' + esc(r.phone) + '">' + esc(r.phone) + "</a>" : ""}${r.booking ? '<a class="btn" href="' + esc(r.booking) + '">訂位</a>' : ""}${star(r)}</div><hr>${r.denny ? "<h3>丹尼評論</h3><p>" + esc(r.denny) + "</p>" : ""}${r.comment ? "<h3>推薦人評論</h3><p>" + esc(r.comment) + "</p>" : ""}<div class="actions"><button id="share">分享</button><a class="btn" href="https://line.me/R/share?text=${encodeURIComponent(url)}">LINE</a><button id="copy">複製網址</button><a href="/recommend?id=${r.id}">${admin ? "編輯餐廳" : "補充或回報錯誤"}</a></div></article>`;
  if (admin) deleteControl($("#copy").parentElement, r);
  if (
    [location.origin + "/", location.origin + "/favorites"].includes(
      document.referrer,
    )
  )
    bind("#back", () => history.back());
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    alert("已複製網址");
  };
  bind("#share", () =>
    navigator.share ? navigator.share({ url, title: r.name }) : copy(),
  );
  bind("#copy", copy);
}
function checks(a) {
  return cats
    .map(
      (c) =>
        `<label><input type="checkbox" name="categories" value="${c}" ${a.includes(c) ? "checked" : ""}>${c}</label>`,
    )
    .join("");
}
function read(f) {
  const d = new FormData(f);
  return { ...Object.fromEntries(d), categories: d.getAll("categories") };
}
const labels = {
  name: "餐廳名稱",
  branch: "主要分店",
  branches: "其他分店標籤（用頓號分隔）",
  address: "地址",
  cork: "開瓶費／瓶",
  glass: "洗杯費／杯",
  comment: "推薦人評論",
  nick: "我的暱稱（必填）",
  city: "縣市",
  district: "行政區",
  intro: "介紹（50 字內）",
  phone: "電話",
  hours: "營業時間",
  booking: "訂位網址",
  denny: "丹尼評論",
};
function recommender(data) {
  return (
    "<p><strong>推薦人　" +
    esc(data.nick?.trim() || "未提供（舊案件）") +
    "</strong></p>"
  );
}
function editor(r = {}, item) {
  const data = item ? JSON.parse(item.data) : {};
  const v = { ...r };
  if (item && r.id)
    v.branches = otherBranches(
      r.branch,
      r.branches,
      data.branch,
      data.branches,
    );
  if (item && !r.id) Object.assign(v, data, { source: "友善推薦" });
  if (item && r.id && data.comment)
    v.comment = [r.comment, data.comment].filter(Boolean).join("／");
  const box = $("#editor");
  box.innerHTML = `<h2>${admin ? (r.id ? "編輯餐廳" : "新增餐廳") : "推薦餐廳"}</h2>${item ? recommender(data) + "<p>原始送件 " + esc(item.data) + "</p>" : ""}<form id="edit">${admin ? '<select name="source">' + sources.map((s) => "<option " + (s === v.source ? "selected" : "") + ">" + s + "</option>").join("") + "</select>" + checks(v.categories || []) : '<select name="type">' + (r.id ? "<option>補充</option><option>錯誤回報</option>" : "<option>推薦</option>") + "</select>" + checks(v.categories || [])}<div class="fields">${Object.entries(
    labels,
  )
    .filter(([k]) => (admin ? k !== "nick" : !["denny"].includes(k)))
    .map(
      ([k, t]) =>
        `<label>${t}<input name="${k}"  value="${esc(!admin && r.id && k === "comment" ? "" : v[k])}"></label>`,
    )
    .join(
      "",
    )}</div><p id="match"></p><button class="primary">${admin ? (item ? "核准並發布" : r.id ? "發布修改" : "確認發布") : "送出審核"}</button></form><hr>`;
  const f = $("#edit");
  f.place = { lat: v.lat, lng: v.lng, address: v.address || "" };
  const addressInput = f.elements.namedItem("address");
  const preview = document.createElement("div");
  addressInput.parentElement.append(preview);
  const showAddress = () => {
    preview.innerHTML = addressLink(addressInput.value);
  };
  f.addEventListener("input", showAddress);
  showAddress();
  const fields = f.querySelector(".fields");
  const compact = document.createElement("div");
  compact.className = "fields essentials";
  const secondary = document.createElement("details");
  secondary.className = "optional";
  secondary.innerHTML = "<summary>補充資料</summary>";
  const categoryBlock = document.createElement("div");
  categoryBlock.className = "categories";
  categoryBlock.innerHTML = "<strong>分類</strong> ";
  for (const el of f.querySelectorAll("[name=categories]"))
    categoryBlock.append(el.parentElement);
  fields.before(compact, secondary);
  secondary.append(fields);
  const basics = ["name", "cork", "glass"];
  for (const k of basics) compact.append(f.elements.namedItem(k).parentElement);
  const optional = Array.from(fields.children);
  const layout = () => {
    for (const label of optional) {
      const input = label.querySelector("input");
      if (input.value.trim() && label.parentElement === fields)
        compact.append(label);
    }
    if (
      !categoryBlock.isConnected ||
      categoryBlock.parentElement === secondary
    ) {
      if (categoryBlock.querySelector(":checked"))
        secondary.before(categoryBlock);
      else secondary.append(categoryBlock);
    }
    secondary.hidden =
      !fields.children.length && categoryBlock.parentElement !== secondary;
  };
  f.addEventListener("input", (ev) => {
    if (ev.target === f) layout();
  });
  queueMicrotask(layout);
  if (!r.id && !item)
    f.querySelector("button.primary").insertAdjacentHTML(
      "beforebegin",
      '<p class="sub">資料可直接送出，未確認的費用請留白。</p>',
    );
  if (!admin) {
    const nick = f.elements.namedItem("nick");
    nick.value = localStorage.getItem(nickKey) || "";
    compact.prepend(nick.parentElement);
    nick.required = true;
    nick.maxLength = 60;
    nick.autocomplete = "nickname";
    nick.insertAdjacentHTML(
      "afterend",
      "<small>僅管理者可見，下次推薦會自動帶入。</small>",
    );
  }
  if (admin) {
    const source = f.elements.namedItem("source");
    source.insertAdjacentHTML("beforebegin", "<strong>收錄來源 </strong>");
    if (item && !r.id) source.disabled = true;
  }

  if (!r.id && !item) {
    addImport(f, admin);
    setupSearch(f, rows, admin);
  } else {
    const refresh = document.createElement("button"),
      results = document.createElement("div");
    refresh.type = "button";
    refresh.textContent = "搜尋並補齊空白欄位";
    f.before(refresh, results);
    refresh.onclick = async () => {
      refresh.disabled = true;
      results.textContent = "查詢營業時間、開瓶費與洗杯費中…";
      try {
        const get = (k) => f.elements.namedItem(k);
        const { candidates, partial } = await lookup(
          get("name").value,
          get("branch").value,
        );
        results.replaceChildren();
        const apply = (p) => {
          for (const k of [
            "address",
            "city",
            "district",
            "intro",
            "phone",
            "booking",
            "hours",
            "cork",
            "glass",
          ]) {
            if (!get(k).value && p[k] != null) get(k).value = p[k];
          }
          for (const el of f.querySelectorAll("[name=categories]"))
            if (p.categories.includes(el.value)) el.checked = true;

          f.dispatchEvent(new Event("input"));
          evidence(results, p, partial);
        };
        if (!candidates.length)
          results.textContent = "未查到資料，已保留原來內容。";
        else if (
          candidates.length === 1 &&
          (!get("address").value ||
            get("address").value === candidates[0].address)
        )
          apply(candidates[0]);
        else
          for (const p of candidates) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent =
              "使用 " + [p.name, p.branch, p.address, p.phone].join(" ");
            button.onclick = () => apply(p);
            results.append(button);
          }
      } catch {
        results.textContent = "暫時無法搜尋，已保留原來內容。";
      } finally {
        refresh.disabled = false;
      }
    };
  }
  if (!admin && !r.id && !item) {
    box
      .querySelector("h2")
      .insertAdjacentHTML(
        "afterend",
        '<details id="ownerSwitch"><summary>切換為丹尼</summary><form><input type="password" name="password" placeholder="管理通關碼" required><button class="primary">保留草稿並切換</button></form></details>',
      );
    bind(
      "#ownerSwitch form",
      async (ev) => {
        const result = await api("login", {
          password: ev.target.elements.password.value,
        });
        if (result.role !== "owner-code")
          throw Error("目前仍是朋友身分，請使用管理通關碼。");
        const draft = read(f);
        const pending = f.dataset.pending,
          preferred = f.dataset.preferred,
          searchText = $(".lookup input").value;
        await start();
        const next = $("#edit");
        if (pending) next.dataset.pending = pending;
        if (preferred) next.elements.namedItem("source").value = preferred;
        if (!draft.name) draft.name = searchText;
        for (const el of next.querySelectorAll("[name=categories]"))
          el.checked = draft.categories.includes(el.value);
        next.dataset.osm = f.dataset.osm || "";
        next.place = f.place;
        for (const k of [
          "name",
          "branch",
          "branches",
          "address",
          "cork",
          "glass",
          "city",
          "district",
          "hours",
          "phone",
          "booking",
          "intro",
        ])
          next.elements.namedItem(k).value = draft[k];
        next.elements.namedItem("denny").value = draft.comment || "";
        next.dispatchEvent(new Event("input"));
      },
      "onsubmit",
    );
  }
  if (admin && window.photos) {
    f.querySelector("button.primary:last-of-type").insertAdjacentHTML(
      "beforebegin",
      '<label>照片（最多 2 MB 的 JPEG）<input type="file" id="photo" accept="image/jpeg"></label><input id="license" placeholder="照片授權依據"><hr>',
    );
  }
  const matches = () =>
    rows.filter(
      (x) =>
        x.id !== r.id &&
        f.elements.namedItem("name").value.trim() &&
        x.name.includes(f.elements.namedItem("name").value.trim()),
    );
  f.oninput = () =>
    ($("#match").innerHTML = matches()
      .map(
        (x) =>
          `已收錄 ${esc(x.name + x.branch)} <a href="/restaurant/${x.id}">查看店家</a>`,
      )
      .join(" "));
  bind(
    "#edit",
    async () => {
      if (f.querySelector(".inlineConfirm") || f.dataset.saving) return;
      const b = read(f);
      b.name =
        b.name.trim() ||
        f.dataset.selectedName ||
        v.name ||
        $(".lookup input")?.value.trim() ||
        "";
      if (item && !r.id) b.source = "友善推薦";
      b.osm = f.dataset.osm || v.osm || "";
      if (f.place?.address === b.address) {
        b.lat = f.place.lat;
        b.lng = f.place.lng;
      }
      if (admin) {
        const existing =
          !r.id && rows.find((x) => x.name.trim() === b.name.trim());
        const button = f.querySelector('button[type="submit"],button.primary');
        if (existing || r.id || item || matches().length) {
          const message = existing
            ? "「" +
              b.name +
              "」已收錄。確認為同一品牌後，只合併分店標籤，保留原有地址、費用、來源及評論。"
            : "確定要發布「" +
              b.name +
              "」的資料嗎？" +
              (matches().length ? "請先核對上方可能重複的品牌。" : "");
          if (
            !(await confirmInline(
              button,
              item
                ? "推薦人　" +
                    (data.nick || "未提供（舊案件）") +
                    "。" +
                    message
                : message,
              existing ? "確認合併分店" : "確認發布",
              f,
            )) ||
            !f.isConnected
          )
            return;
        }
        f.dataset.saving = "true";
        button.disabled = true;
        try {
          const file = $("#photo")?.files[0];
          if (file) {
            b.license = $("#license").value.trim();
            if (file.size > 2000000 || file.type !== "image/jpeg" || !b.license)
              throw Error("請選擇 2 MB 內 JPEG 並填寫授權依據");
            b.image = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(",")[1]);
              reader.onerror = reject;
              reader.readAsDataURL(file);
            });
          }
          await api("admin/save", {
            ...(existing
              ? {
                  ...existing,
                  branches: otherBranches(
                    existing.branch,
                    existing.branches,
                    b.branch,
                    b.branches,
                  ),
                }
              : b),
            active: existing?.active ?? r.active,
            id: existing?.id || r.id,
            version: existing?.version || r.version,
            caseId: item?.id,
          });
        } catch (error) {
          delete f.dataset.saving;
          button.disabled = false;
          throw error;
        }
      } else {
        const result = await api("submissions", {
          ...b,
          target: r.id || rows.find((x) => x.name.trim() === b.name.trim())?.id,
        });
        if (b.nick) rememberNick(b.nick);
        alert("已送審，案件編號 " + result.id);
      }
      if (f.dataset.pending) {
        advanceDraft(f);
        return;
      }
      location.href = management ? "/admin" : "/";
    },
    "onsubmit",
  );
  box.scrollIntoView();
}
function alertSettings() {
  $("#logout").insertAdjacentHTML(
    "afterend",
    '<details id="alerts" class="muse"><summary>Muse 待審提醒設定</summary><p id="alertStatus" role="status">正在查詢…</p><button id="checkAlerts">檢查連線狀態</button><p>這是定期查詢，需另外在手機 Muse 完成設定。持有專用金鑰即可查看待審內容與暱稱、核准發布或駁回。僅限管理者使用。重新產生會停用原金鑰。</p><button id="alertSetup">產生專用金鑰</button> <button id="alertStop">停用金鑰</button><div id="alertGuide" hidden><p>請在離開此頁前複製專用金鑰，貼到 Muse 安全頁面的 alertKey 欄位。不要貼進對話。</p><button class="primary" id="copyKey">複製專用金鑰</button><p role="status" id="keyStatus"></p><details><summary>需要建立連接器時才展開</summary><textarea readonly rows="6"></textarea><button id="copyGuide">複製指令</button></details></div></details>',
  );
  async function refreshAlerts() {
    const state = await api("admin/review-alerts");
    $("#alertStatus").textContent =
      (state.push ? "已設定即時通知端點。" : "即時通知未連接。") +
      (state.enabled
        ? state.lastChecked
          ? "最近成功查詢時間為 " +
            new Date(state.lastChecked).toLocaleString("zh-TW", {
              timeZone: "Asia/Taipei",
            }) +
            "（台灣時間）。查詢成功不代表手機已收到通知。"
          : "已建立金鑰，尚未收到成功查詢。"
        : "尚未設定定期查詢。");
    $("#alertStop").hidden = !state.enabled;
    $("#alertSetup").textContent = state.enabled
      ? "重新產生金鑰"
      : "產生專用金鑰";
  }
  bind("#checkAlerts", refreshAlerts);
  if (location.hash === "#alerts" || path === "/alert-key")
    $("#alerts").open = true;
  refreshAlerts().catch(() => {
    $("#alertStatus").textContent = "無法取得連線狀態，請重試。";
  });
  let alertKey;
  bind("#alertSetup", async () => {
    if (
      !(await confirmInline(
        $("#alertSetup"),
        "要建立審核金鑰並停用舊金鑰嗎？",
        "確認建立",
      ))
    )
      return;
    alertKey = (await api("admin/review-alerts", {})).key;
    $("#alertGuide textarea").value =
      "請使用 https://dennyieat.iproom.com/alerts.json 建立丹尼老饕待審提醒連接器，讓我透過安全憑證欄位設定 Bearer 金鑰。請先測試連線，再每 180 分鐘查一次。首次有待審案件或最新序號 last 增加時，請列出待審內容並附上 review 審核連結。只有我明確確認單一序號及動作後才能核准或駁回，逐件確認。沒有新案件時不用通知。如果不支援請明確告知。";
    $("#keyStatus").textContent = "";
    $("#alertGuide").hidden = false;
    await refreshAlerts();
  });
  bind("#copyGuide", async () => {
    await navigator.clipboard.writeText($("#alertGuide textarea").value);
    alert("已複製指令");
  });
  bind("#copyKey", async () => {
    await navigator.clipboard.writeText(alertKey);
    $("#keyStatus").textContent = "已複製，請切回 Muse 的安全頁面貼上。";
  });
  bind("#alertStop", async () => {
    if (
      await confirmInline(
        $("#alertStop"),
        "停用 Muse 待審查詢與審核？",
        "確認停用",
      )
    ) {
      await api("admin/review-alerts", { revoke: true });
      alertKey = null;
      $("#alertGuide").hidden = true;
      await refreshAlerts();
      alert("已停用");
    }
  });
}
async function panel() {
  const cases = await api("admin/submissions");
  main.innerHTML += `<h1>管理後台</h1><button id="new">新增餐廳</button> <button id="logout">登出</button><hr><h2>待處理案件（${cases.length}）</h2>${cases.map((c, i) => `<article id="${esc(c.id)}">${recommender(JSON.parse(c.data))}${esc(c.data)}<br><small>${c.sent ? "MUSE 已通知" : c.attempts ? "MUSE 通知失敗" : "即時通知未送出"}</small> ${!c.sent && window.museReady ? `<button id="retry${i}">重送通知</button>` : ""}<br><button id="open${i}">審核</button><button id="save${i}">暫存</button><button id="reject${i}">拒絕</button></article>`).join("")}<hr><section id="restaurantManager"><h2>餐廳管理</h2>
<input type="search" id="manageSearch" aria-label="搜尋餐廳" placeholder="搜尋店名、分店、地區或地址">
<p id="manageCount" role="status"></p>
${rows
  .map(
    (r, i) => `<div class="manageRow" id="manageRow${i}">
<div class="manageName"><strong>${esc(r.name)}</strong> ${esc(branchTags(r.branch, r.branches).join("、"))}
${r.active ? "" : "<span>已下架</span>"}
${r.photo ? "" : `<a target="_blank" rel="noopener noreferrer" title="在 Wikimedia Commons 搜尋，使用前請核對店家與授權" href="https://commons.wikimedia.org/wiki/Special:MediaSearch?type=image&amp;search=${encodeURIComponent([r.name, r.branch].filter(Boolean).join(" "))}">待補圖 · 搜尋照片 ↗</a>`}</div>
<div class="manageButtons"><button id="edit${i}">修改</button><button id="hide${i}">${r.active ? "下架" : "恢復"}</button></div>
</div>`,
  )
  .join("")}</section>`;
  const search = $("#manageSearch");
  const normalize = (value) =>
    value
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll("臺", "台")
      .replace(/\s/g, "");
  const entries = rows.map((r, i) => ({
    el: $("#manageRow" + i),
    text: normalize(
      [
        r.name,
        r.branch,
        r.branches,
        r.city,
        r.district,
        r.address,
        r.source,
        r.phone,
        ...(r.categories || []),
        r.active ? "已上架" : "已下架",
      ].join(" "),
    ),
  }));
  search.oninput = () => {
    $("#restaurantManager .inlineConfirm button")?.click();
    const terms = search.value.trim().split(/\s+/).map(normalize);
    let count = 0;
    for (const { el, text } of entries) {
      el.hidden = !terms.every((term) => text.includes(term));
      if (!el.hidden) count++;
    }
    $("#manageCount").textContent = count
      ? "顯示 " + count + " 家，共 " + rows.length + " 家"
      : "沒有符合的餐廳";
  };
  search.oninput();
  bind("#new", () => editor());
  alertSettings();
  bind("#logout", async () => {
    await api("logout", {});
    location.reload();
  });
  cases.forEach((c, i) => {
    if (location.hash.slice(1) === c.id)
      document.getElementById(c.id)?.scrollIntoView();
    bind("#retry" + i, async () => {
      await api("admin/retry", { id: c.id });
      location.reload();
    });
    bind("#open" + i, () =>
      editor(
        rows.find((r) => r.id === JSON.parse(c.data).target),
        c,
      ),
    );
    for (const [k, status] of [
      ["save", "暫存"],
      ["reject", "拒絕"],
    ])
      bind("#" + k + i, async () => {
        await api("admin/decision", { id: c.id, status });
        location.reload();
      });
  });
  rows.forEach((r, i) => {
    bind("#edit" + i, () => editor(r));
    deleteControl($("#hide" + i).parentElement, r, $("#hide" + i));
    bind("#hide" + i, async () => {
      if (
        await confirmInline(
          $("#hide" + i),
          "確定要" + (r.active ? "下架" : "恢復") + "「" + r.name + "」嗎？",
          r.active ? "確認下架" : "確認恢復",
        )
      ) {
        await api("admin/save", { ...r, active: 1 - r.active });
        location.reload();
      }
    });
  });
}
async function start() {
  const data = await api("restaurants");
  admin = data.admin;
  if (path === "/alert-key") {
    if (!admin) return gate();
    main.innerHTML =
      '<h1>Muse 提醒金鑰</h1><a href="/admin">返回管理後台</a> <button id="logout">登出</button>';
    alertSettings();
    bind("#logout", async () => {
      await api("logout", {});
      location.replace("/");
    });
    return;
  }
  window.photos = data.photos;
  window.museReady = data.museReady;
  rows = data.rows.filter((r) => management || path === "/manage" || r.active);
  if (path === "/manage" && !admin) return gate();
  if (management && !admin) return gate();
  main.innerHTML = `<header><a href="/"><img width="54" src="/seal.svg"><strong>丹尼老饕<small>Denny’s Gourmet</small></strong></a><nav>${[["/", "餐廳清單"], ["/favorites", "我的收藏"], ["/recommend", admin ? "新增餐廳" : "推薦餐廳"], ...(admin ? [["/admin", "管理"]] : [])].map(([p, t]) => `<a class="${p === path ? "current" : ""}" href="${p}">${t}</a>`).join("")}</nav></header><section id="editor"></section>`;
  if (management) await panel();
  else if (path === "/manage") manageFromMuse();
  else if (path === "/recommend")
    editor(
      rows.find((r) => r.id === new URLSearchParams(location.search).get("id")),
    );
  else if (path.startsWith("/restaurant/"))
    detail(rows.find((r) => r.id === path.split("/")[2]));
  else list();
  if (!management) {
    main.insertAdjacentHTML(
      "beforeend",
      '<hr><button id="switch">' +
        (admin ? "登出管理者" : "切換通關碼") +
        "</button>",
    );
    bind("#switch", async () => {
      await api("logout", {});
      rememberNick("");
      location.replace("/");
    });
    if (!admin) {
      $("#switch").insertAdjacentHTML(
        "beforebegin",
        '<button id="editNick">設定暱稱</button> ',
      );
      bind("#editNick", () => {
        const next = prompt(
          "我的暱稱（必填，最多 60 字）",
          localStorage.getItem(nickKey) || "",
        );
        if (next === null) return;
        if (!next.trim()) throw Error("請填寫我的暱稱");
        if (next.trim().length > 60) throw Error("暱稱請勿超過 60 字");
        rememberNick(next);
        const input = $("#edit [name=nick]");
        if (input) input.value = next.trim();
      });
    }
  }
  main.onclick = (ev) => {
    const id = ev.target.dataset.star;
    if (!id) return;
    fav.includes(id) ? fav.splice(fav.indexOf(id), 1) : fav.push(id);
    localStorage.fav = JSON.stringify(fav);
    ev.target.textContent = fav.includes(id) ? "♥" : "♡";
    window.redraw?.();
  };
}
start().catch((e) => {
  if (!$(".gate")) main.textContent = e.message;
});
import { addImport, advanceDraft } from "./muse-import.js";
if (path === "/manage")
  window.addEventListener("hashchange", () => location.reload());
