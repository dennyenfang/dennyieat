let pending;
export function confirmInline(anchor, message, action, form) {
  pending?.();
  return new Promise((resolve) => {
    const panel = document.createElement("section");
    panel.className = "inlineConfirm";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", action);
    panel.innerHTML =
      '<p></p><div class="actions"><button type="button">取消</button><button class="primary" type="button"></button></div>';
    panel.querySelector("p").textContent = message;
    const [cancel, accept] = panel.querySelectorAll("button");
    accept.textContent = action;
    if (form) cancel.textContent = "返回修改";
    anchor.after(panel);
    anchor.hidden = true;
    const abort = new AbortController();
    const finish = (yes, focus = true) => {
      abort.abort();
      pending = null;
      panel.remove();
      anchor.hidden = false;
      if (focus && !yes) anchor.focus({ preventScroll: true });
      resolve(yes);
    };
    pending = () => finish(false, false);
    cancel.onclick = () => finish(false);
    accept.onclick = () => finish(true);
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") finish(false);
      },
      { signal: abort.signal },
    );
    form?.addEventListener("input", pending, { signal: abort.signal });
    panel.scrollIntoView({ block: "nearest" });
    cancel.focus({ preventScroll: true });
  });
}
