self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate")
    e.respondWith(
      fetch(e.request).catch(
        () =>
          new Response(
            "<meta charset=utf-8><h1>丹尼老饕</h1>請連上網路後重新整理。",
            { headers: { "Content-Type": "text/html;charset=UTF-8" } },
          ),
      ),
    );
});
