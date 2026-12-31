const keys = new Map(
  Object.entries({
    店名: "name",
    餐廳名稱: "name",
    分店: "branch",
    主要分店: "branch",
    其他分店: "branches",
    地址: "address",
    開瓶費: "cork",
    洗杯費: "glass",
    評論: "comment",
    推薦人評論: "comment",
  }),
);
export function parseRestaurant(text) {
  const fields = {},
    warnings = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = raw
      .replaceAll("**", "")
      .trim()
      .replace(/^[-•]\s*/, "")
      .match(/^([^:：]+)[:：]\s*(.+)$/);
    if (!m) continue;
    const k = keys.get(m[1].trim());
    let v = m[2].trim();
    if (!k || !v || /^(未知|不詳|無資料|未提供|待確認)$/.test(v)) continue;
    if (k === "glass" || k === "cork") {
      const unit = k === "glass" ? "杯" : "瓶";
      const match = v.match(
        new RegExp(
          "^(?:每" +
            unit +
            ")? *[$＄]? *([0-9]+) *元? *(?:[/／]" +
            unit +
            ")?$",
        ),
      );
      if (match) v = match[1];
      else if (v === "免費" || v === "免" + m[1].trim()) v = "0";
      else {
        warnings.push(m[1].trim());
        delete fields[k];
        continue;
      }
    }
    if (fields[k] !== undefined && fields[k] !== v) {
      warnings.push(m[1].trim());
      delete fields[k];
    } else fields[k] = v;
  }
  for (const label of warnings) delete fields[keys.get(label)];
  return { fields, warnings };
}
export function addImport(form, admin) {
  const panel = document.createElement("details");
  panel.className = "muse";
  panel.open = location.hash === "#muse";
  panel.innerHTML =
    '<summary>從 MUSE 貼上餐廳資料</summary><p>複製下方指令給 MUSE，再把回覆貼回來。只會填入空白欄位，請核對後再送出。</p><p class="prompt">請把這家店整理成純文字，每行一欄，用冒號分隔。欄位為店名、分店、地址、開瓶費、洗杯費、評論。開瓶費以每瓶、洗杯費以每杯新臺幣整數表示。未知或有條件的費用留白。只保留我提供的評論，勿加入個資。</p><button type="button">複製指令</button><textarea rows="5" aria-label="貼上 MUSE 回覆" placeholder="店名：…&#10;分店：…&#10;地址：…"></textarea><button type="button">填入下方表單</button><p role="status"></p>';
  form.before(panel);
  if (location.hash.startsWith("#muse?")) {
    const params = new URLSearchParams(location.hash.slice(6));
    form.dataset.museDraft = "1";
    form.dataset.place = params.get("place") || "";
    const source =
      params.get("source") === "推薦餐廳" ? "友善推薦" : params.get("source");
    if (["丹尼親訪", "友善推薦"].includes(source)) {
      form.dataset.preferred = source;
      if (admin) form.elements.namedItem("source").value = source;
    }
    const more = params
      .getAll("next")
      .filter((x) => x.trim() && x.length <= 180)
      .slice(0, 9);
    if (more.length) {
      form.dataset.pending = JSON.stringify(more);
      const skip = document.createElement("button");
      skip.textContent = "略過這家，繼續下一家（還有 " + more.length + " 家）";
      skip.onclick = () => advanceDraft(form);
      panel.before(skip);
    }
    for (const k of [
      "name",
      "branch",
      "branches",
      "address",
      "cork",
      "glass",
    ]) {
      const value = params.get(k);
      if (
        !value ||
        value.length > 180 ||
        (["glass", "cork"].includes(k) && !/^\d+$/.test(value))
      )
        continue;
      form.elements.namedItem(k).value = value;
    }
    const notice = document.createElement("p");
    notice.textContent = admin
      ? "已帶入 Muse 草稿。請核對分店與費用，確認後直接發布。"
      : "已帶入 Muse 草稿，可直接送審。暱稱會自動帶入，沒有也可留白。";
    panel.before(notice);
    history.replaceState(null, "", location.pathname);
    queueMicrotask(() => form.dispatchEvent(new Event("input")));
  }
  const [copy, fill] = panel.querySelectorAll("button"),
    msg = panel.querySelector("[role=status]");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(
        panel.querySelector(".prompt").textContent,
      );
      msg.textContent = "已複製，請貼給 MUSE。";
    } catch {
      msg.textContent = "請長按上方文字複製。";
    }
  };
  fill.onclick = () => {
    const { fields, warnings } = parseRestaurant(
      panel.querySelector("textarea").value,
    );
    let n = 0;
    for (const [k, v] of Object.entries(fields)) {
      const el = form.elements.namedItem(k);
      if (el && !el.value.trim()) {
        el.value = v;
        n++;
      }
    }
    form.dispatchEvent(new Event("input"));
    msg.textContent =
      (n ? "已填入 " + n + " 欄，請核對。" : "沒有可填入的欄位，請確認格式。") +
      (warnings.length ? "請手動核對" + warnings.join("、") + "。" : "");
  };
}
export function advanceDraft(form) {
  const [name, ...more] = JSON.parse(form.dataset.pending);
  const params = new URLSearchParams({
    name,
    source: form.dataset.preferred || "友善推薦",
  });
  for (const n of more) params.append("next", n);
  location.hash = "muse?" + params;
  location.reload();
}
