import pages from "./place-pages.js";
import { suggestion, norm } from "../public/search.js";

// Public directory only. Keep signed-in restaurant details out of shareable URLs.
export async function candidates(assets, origin, params) {
  if (!assets) return [];
  const name = params.get("name"),
    branch = params.get("branch") || "";
  const q = norm(name),
    b = norm(branch);
  if (!q) return [];
  const prefix = name.slice(0, 2);
  const matches = [];
  const indexes = pages
    .map(([start, end], i) =>
      end >= prefix && start <= prefix + "\uffff" ? i : -1,
    )
    .filter((i) => i >= 0)
    .slice(0, 3);
  await Promise.all(
    indexes.map(async (page) => {
      const res = await assets.fetch(
        new URL("/places/" + page + ".json", origin).href,
      );
      if (!res.ok) return;
      const rows = await res.json();
      rows.forEach((p, i) => {
        if (!p.osm || !p.name.startsWith(prefix)) return;
        const n = norm(p.name),
          full = n + norm(p.branch);
        if (
          !(n === q || full === q || full.startsWith(q)) ||
          (b && !full.includes(b))
        )
          return;
        const {
          name,
          branch = "",
          city,
          district,
          address,
          categories,
          phone = "",
          hours = "",
        } = suggestion(p);
        const url = new URLSearchParams(params);
        url.set("place", page * 1000 + i + "-" + p.osm);
        matches.push({
          name,
          branch,
          city,
          district,
          address,
          categories,
          phone,
          hours,
          reviewUrl: "https://dennyieat.iproom.com/recommend#muse?" + url,
          exact: n === q || full === q,
        });
      });
    }),
  );
  return matches
    .sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) || a.name.length - b.name.length,
    )
    .slice(0, 6);
}
