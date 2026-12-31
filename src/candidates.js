import { combine, patterns } from "../public/web-search.js";
import { directories } from "./directory.js";
export async function candidates(params, provider) {
  const name = params.get("name"),
    branch = params.get("branch") || "";
  const query = [name, branch].filter(Boolean).join(" ");
  const cache = globalThis.caches?.default;
  const key =
    "https://dennyieat.iproom.com/_search/v7/" +
    encodeURIComponent(JSON.stringify([name, branch]));
  const hit = await cache?.match(key);
  if (hit) return hit.json();
  let pages = [],
    partial = false;
  if (provider) {
    for (const pattern of patterns)
      pages.push(...(await provider(query + " " + pattern)));
  } else {
    const data = await directories(name, branch);
    partial = data.some((x) => x.status === "rejected");
    pages = data.flatMap((x) => x.value || []);
  }
  const items = combine(name, branch, pages);
  const output = { items, partial };
  if (items.length)
    await cache
      ?.put(
        key,
        Response.json(output, {
          headers: { "cache-control": "public,max-age=3600" },
        }),
      )
      .catch(() => {});
  return output;
}
