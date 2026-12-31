export function addImport(form, admin) {
  if (location.hash.startsWith("#muse?")) {
    const params = new URLSearchParams(location.hash.slice(6));
    form.dataset.museDraft = "1";
    if (params.get("autoHours") === "1")
      form.dataset.autoHours = params.get("hours") || "";
    const tags = (params.get("categories") || "").split("、");
    for (const el of form.querySelectorAll("[name=categories]"))
      el.checked = tags.includes(el.value);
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
      form.before(skip);
    }
    for (const k of [
      "name",
      "branch",
      "branches",
      "address",
      "hours",
      "phone",
      "booking",
      "intro",
      "city",
      "district",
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
      ? "已帶入 Muse 草稿，確認後即可發布。"
      : "已帶入 Muse 草稿，請確認推薦資料與暱稱後送審。";
    form.before(notice);
    history.replaceState(null, "", location.pathname);
    queueMicrotask(() => form.dispatchEvent(new Event("input")));
  }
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
