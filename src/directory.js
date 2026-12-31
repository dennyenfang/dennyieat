import { norm } from "../public/search.js";
const tv = "https://supertaste.tvbs.com.tw";
async function page(url) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(5000),
    redirect: "manual",
    headers: { Accept: "text/html" },
  });
  if (!r.ok) throw Error("directory " + r.status);
  return r.text();
}
export function foodPages(html, name) {
  const data = JSON.parse(
    html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1] || "{}",
  );
  const out = [];
  function walk(o) {
    if (!o || typeof o !== "object" || out.length >= 12) return;
    if (o.id && o.address && Array.isArray(o.openingHoursList)) {
      const title = [o.name, o.storeName, o.displayName].find(
        (x) => x && norm(x).includes(norm(name)),
      );
      if ((title || o.name) && /^[0-9a-f]{24}$/.test(o.id)) {
        const url = "https://ifoodie.tw/restaurant/" + o.id;
        out.push({
          title: title || o.name,
          url,
          unmatched: !title,
          address: o.address,
          phone: o.phone,
          feeText: [o.aiLong, o.primaryCheckin?.description]
            .filter(Boolean)
            .join("\n"),
          text: [o.address, o.phone, ...(o.categories || []), o.aiShort].join(
            "\n",
          ),
          schedule: o.openingHoursList.join("、").replaceAll("星期", "週"),
          booking: o.bookingUrl,
          kind: o.categories,
        });
      }
      return;
    }
    for (const v of Object.values(o)) walk(v);
  }
  walk(data.props?.initialState);
  return out;
}
export function cardPage(html, url) {
  for (const match of html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs,
  )) {
    let info;
    try {
      info = JSON.parse(match[1]);
    } catch {
      continue;
    }
    for (const d of [info["@graph"] || info].flat()) {
      if (!d.address?.streetAddress || !d.name) continue;
      const a = d.address;
      return [
        {
          title: d.name,
          address: a.addressLocality + a.addressRegion + a.streetAddress,
          url,
          text: [
            a.addressLocality + a.addressRegion + a.streetAddress,
            d.telephone?.replace("+886-", "0"),
          ].join("\n"),
          schedule: d.openingHoursSpecification?.description,
        },
      ];
    }
  }
  return [];
}
export async function directories(name, branch) {
  const query = encodeURIComponent([name, branch].filter(Boolean).join(" "));
  const tvbs = async () => {
    const html = await page(tv + "/search?q=" + query);
    const paths = [
      ...new Set(
        [...html.matchAll(/href="(\/infocard\/\d+)"/g)].map((m) => m[1]),
      ),
    ].slice(0, 3);
    return (
      await Promise.all(
        paths.map((path) =>
          page(tv + path)
            .then((html) => cardPage(html, tv + path))
            .catch(() => []),
        ),
      )
    ).flat();
  };
  const list = async () =>
    foodPages(await page("https://ifoodie.tw/explore/list/" + query), name);
  const result = await Promise.allSettled([tvbs(), list()]);
  if (result[1].value)
    result[1].value = result[1].value.filter((x) => {
      if (!x.unmatched) return true;
      const [address, phone] = x.text.split("\n");
      if (
        address &&
        phone &&
        result[0].value?.some(
          (p) =>
            norm(p.title).includes(norm(name)) &&
            norm(p.text).includes(norm(phone)) &&
            norm(p.text).includes(norm(address.split("號")[0] + "號")),
        )
      ) {
        x.title = name;
        return true;
      }
      return false;
    });
  return result;
}
