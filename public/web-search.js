import { street, sameLocation, key } from "./merge.js";
import { norm, suggestion } from "./search.js";
const tiers = ["官網", "社群", "Google Maps", "食記與公開資料"];
export const patterns = [
  "官方網站 營業時間 地址 電話 訂位",
  "官方粉絲專頁 site:facebook.com OR site:instagram.com",
  "site:google.com/maps 台灣 地址",
  "食記 部落格 營業時間 地址 電話",
  "自備酒 開瓶費 每瓶 洗杯費 每杯",
  "site:supertaste.tvbs.com.tw 食尚玩家 營業時間",
  "site:ifoodie.tw 愛食記 營業時間",
];
export async function searchWeb(query) {
  const res = await fetch("https://mcp.exa.ai/mcp", {
    method: "POST",
    signal: AbortSignal.timeout(4800),
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "web_search_exa", arguments: { query, numResults: 6 } },
    }),
  });
  if (!res.ok) throw Error("search " + res.status);
  const raw = await res.text();
  const result = JSON.parse(
    raw
      .split("\n")
      .find((l) => l.startsWith("data: "))
      ?.slice(6) || raw,
  ).result;
  if (!result?.content || result.isError) throw Error("search unavailable");
  return result.content.flatMap(({ text }) =>
    (text || "").split(/\n---+\s*\n(?=Title:)/).flatMap((part) => {
      const match = part.match(/^Title: (.+)\r?\nURL: (https:\/\/\S+)/m);
      if (!match || match[2].length > 1200 || !URL.canParse(match[2]))
        return [];
      return [
        {
          title: match[1],
          url: match[2],
          text: part.slice(match.index + match[0].length, 12000),
        },
      ];
    }),
  );
}
function tier(host, title) {
  if (/(^|\.)((facebook|instagram)\.com)$/.test(host)) return 1;
  if (/(^|\.)google\.(com|com.tw)$/.test(host)) return 2;
  if (
    /官網|官方網站|官方網站首頁/.test(title) &&
    !/食記|懶人包|推薦|攻略/.test(title)
  )
    return 0;
  return 3;
}
const unique = (a) => [...new Set(a)];
export function prices(text, key) {
  const label = key === "cork" ? "開瓶費" : "洗杯費",
    unit = key === "cork" ? "瓶" : "杯";
  const values = [];
  text = text
    .normalize("NFKC")
    .replace(/【(開瓶費|洗杯費)(?:計算)?】\s*/g, "$1")
    .replace(/酒具服務費|酒杯清潔費/g, "洗杯費")
    .replace(/\/每([杯瓶])/g, "/$1");
  for (const line of text
    .split(/[\n。；;！]/)
    .flatMap((part) =>
      /開瓶費.*?,.*?洗杯費|洗杯費.*?,.*?開瓶費/.test(part)
        ? part.split(/,(?=[^,]*(?:開瓶費|洗杯費))/)
        : [part],
    )) {
    if (
      !line.includes(label) ||
      /滿|抵|活動|優惠|限|低消|自備杯|另計|酒類|烈酒|葡萄酒|紅酒|白酒|威士忌|起跳|酌收.*起|啤酒|視情況|原價|以前|曾經|首瓶|第一|第二|[0-9]\s*[-~～至]\s*\d/.test(
        line,
      )
    )
      continue;
    const s = line
      .replace(/\s/g, "")
      .normalize("NFKC")
      .replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    if (
      /是否|有沒有|可否|不免|需不需要|不再免|\?|？|每桌|每人|每組|自備酒杯/.test(
        s,
      )
    )
      continue;
    if (
      new RegExp(
        "(?<!不)(?:免(?:收取?)?|不收取?|無)" +
          label +
          "(?![?？])|" +
          label +
          "[:]?免費",
      ).test(s)
    )
      values.push(0);
    const price = new RegExp(
      "(?:每" +
        unit +
        label +
        "|" +
        label +
        "[:]?每" +
        unit +
        "|" +
        label +
        "[:]?一" +
        unit +
        ")[:]?(?:台幣)?(?:NT)?[$]?([0-9]{1,5})(?:元|塊|$)",
      "i",
    );
    const m =
      s.match(price) ||
      s.match(
        new RegExp(
          label + "[: ]?(?:NT)?[$]?(\\d{1,5})(?:元)?(?:/|每|一)" + unit,
          "i",
        ),
      );
    if (m) values.push(+m[1]);
    const reversed = s.match(
      new RegExp(
        "每" + unit + "(?:酌收|收取|收)?(?:NT)?[$]?(\\d{1,5})元" + label,
        "i",
      ),
    );
    if (reversed) values.push(+reversed[1]);
  }
  return unique(values);
}
function facts(page, name, branch) {
  const { url, title } = page,
    host = new URL(url).hostname.replace(/^www\./, "");
  if (/(^|\.)openstreetmap\.org$|^exa\.ai$|^maps\.apple\.com$/.test(host))
    return;
  const text = (title + "\n" + page.text + "\n" + (page.feeText || ""))
    .normalize("NFKC")
    .replaceAll("臺", "台");
  const n = key(name);
  if (
    !key(title).includes(n) ||
    (branch && !key(text).includes(key(branch)) && !page.matchedBranch) ||
    /懶人包|必吃\d+家|精選\d+|美食地圖/.test(title)
  )
    return;
  const rank = tier(host, title);
  if (rank === 2 && !new URL(url).pathname.startsWith("/maps")) return;
  const addresses = unique(
    [
      ...text.matchAll(
        /([\u4e00-\u9fff]{2}[縣市])([\u4e00-\u9fff]{1,3}?[區鄉鎮市])([\u4e00-\u9fff\d之巷弄段 -]{1,24}?(?:路|街|道|巷|弄|段)[\u4e00-\u9fff\d -]{0,13}?\d+(?:-\d+)?號)/g,
      ),
    ].map((m) => m[0].replace(/\s/g, "")),
  );
  const distinct = unique(addresses.map(street));
  const ambiguous = distinct.length > 1;
  const phones = unique(
    [
      ...text.matchAll(
        /(?:\+886[\s-]?|0)(?:2|3|4|5|6|7|8|9)[ )-]?(?:\d[ -]?){7,8}(?!\d)/g,
      ),
    ]
      .map((m) => m[0].replace(/^\+886/, "0").replace(/\D/g, ""))
      .filter((v) => /^0\d{8,9}$/.test(v)),
  );
  const hours = unique(
    [
      ...text.matchAll(
        /(?:營業時間|營業時段|營業資訊|開店時間|週[一二三四五六日]|每天|每日)[：:\s]*(.{0,25}?\d{1,2}:\d\d\s*[-~～–—至]\s*\d{1,2}:\d\d(?:[、，, ]+\s*\d{1,2}:\d\d\s*[-~～–—至]\s*\d{1,2}:\d\d)?)/g,
      ),
    ].map((m) =>
      m[1]
        .replace(/^.*?(?=\d{1,2}:)/, "")
        .replace(/\s/g, "")
        .replace(/[~～–—至]/g, "-"),
    ),
  );
  const rest = text.match(
    /(?:每)?[週星]期?([一二三四五六日])(?:固定)?(?:公休|店休|休息)/,
  )?.[1];
  return {
    rank,
    schedule: page.schedule,
    kind: page.kind,
    host,
    url,
    textArea: text.match(/[一-龥]{2}[縣市][一-龥]{2}[區鄉鎮市]/)?.[0],
    address: page.address || (ambiguous ? undefined : addresses[0]),
    phone: page.phone || (phones.length === 1 ? phones[0] : undefined),
    hours:
      hours[0] ||
      (rank === 2
        ? text.match(/\b\d{1,2}:\d{2}\s*[-–~至]\s*\d{1,2}:\d{2}/)?.[0]
        : undefined),
    rest,
    cork: ambiguous ? [] : prices(text, "cork"),
    glass: ambiguous ? [] : prices(text, "glass"),
    booking: /^https:\/\/(?:inline\.app|www\.opentable\.com\.tw)\//.test(
      page.booking,
    )
      ? page.booking
      : /^(?:inline\.app|www\.opentable\.com\.tw|opentable.com.tw)$/.test(host)
        ? url
        : undefined,
    style: text.match(
      /石頭火鍋|義大利料理|日本料理|牛排館|火鍋|台菜|川菜|粵菜|義式料理|燒肉|居酒屋|法式料理|壽司|拉麵/,
    )?.[0],
  };
}
export function combine(name, branch, pages) {
  const byUrl = new Map();
  for (const page of pages) {
    const old = byUrl.get(page.url);
    if (!old) {
      byUrl.set(page.url, page);
      continue;
    }
    byUrl.set(page.url, {
      ...old,
      ...Object.fromEntries(
        Object.entries(page).filter(([, v]) => v != null && v !== ""),
      ),
      text: unique([old.text, page.text].filter(Boolean)).join("\n"),
    });
  }
  const docs = Array.from(byUrl.values())
    .map((p) => facts(p, name, branch))
    .filter(Boolean)
    .sort(
      (a, b) => (a.rank === 2 ? -1 : a.rank) - (b.rank === 2 ? -1 : b.rank),
    );
  const addresses = [];
  for (const d of docs) {
    if (!d.address) continue;
    const prior = docs.find(
      (x) => addresses.includes(x.address) && sameLocation(x, d),
    );
    if (prior) d.address = prior.address;
    else addresses.push(d.address);
  }
  if (!addresses.length && docs.length) addresses.push("");
  return addresses
    .slice(0, 8)
    .map((address) => {
      const base = docs.filter((d) => d.address === address);
      const group = !address
        ? docs
        : docs.filter(
            (d) =>
              d.address === address ||
              (!d.address &&
                ((d.phone && base.some((x) => x.phone === d.phone)) ||
                  (addresses.length === 1 &&
                    (branch ||
                      d.rank < 2 ||
                      (norm(d.url).includes("google.com/maps/place/") &&
                        d.rank === 2) ||
                      d.textArea === address.slice(0, 6))))),
          );

      const get = (k) => {
        const values = unique(group.flatMap((d) => d[k] ?? []));
        const support = group.filter((d) =>
          [d[k]].flat().some((v) => v != null),
        );
        const primary =
          support.find((d) => d.rank === 2) || support.find((d) => d.rank < 2);
        const best = primary
          ? [primary[k]].flat()[0]
          : values.slice().sort((a, b) => score(b) - score(a))[0];
        function score(value) {
          return unique(
            support
              .filter((d) => [d[k]].flat().includes(value))
              .map((d) => d.host),
          ).length;
        }
        return best ?? null;
      };
      const style = group.find((d) => d.style)?.style || "";
      const schedule = group.find((d) => d.rank <= 2 && d.hours)
        ? null
        : group.find((d) => d.schedule)?.schedule;
      const hours = get("hours"),
        rest = get("rest");
      const item = suggestion({
        name,
        branch,
        address,
        kind: "restaurant",
        categories: suggestion({
          name: [style, ...group.flatMap((d) => d.kind || [])].join(" "),
        }).categories,
      });
      return {
        ...item,
        phone: get("phone") || "",
        hours:
          schedule ||
          (hours
            ? [hours, rest ? "週" + rest + "公休" : ""]
                .filter(Boolean)
                .join("，")
            : ""),
        booking: get("booking") || "",
        intro: style
          ? [item.city + item.district, style].filter(Boolean).join(" · ")
          : "",
        cork: get("cork"),
        glass: get("glass"),
        references: group.slice(0, 18).map((d) => ({
          label:
            d.host === "supertaste.tvbs.com.tw"
              ? "食尚玩家"
              : d.host === "ifoodie.tw"
                ? "愛食記"
                : tiers[d.rank],
          url: d.url,
        })),
      };
    })
    .sort(
      (a, b) =>
        Number(b.references.some((r) => r.label === "Google Maps")) -
          Number(a.references.some((r) => r.label === "Google Maps")) ||
        b.references.length - a.references.length,
    );
}

export async function webLookup(name, branch) {
  const q = '"' + [name, branch].filter(Boolean).join(" ") + '" ';
  const run = (i) => searchWeb(q + patterns[i]).catch(() => []);
  const official = await searchWeb(
    q + "官網 官方粉絲專頁 Facebook 營業時間 電話 開瓶費 洗杯費",
  ).catch(() => []);
  const maps = await run(2);
  const reviews = [
    await searchWeb(q + "食記 部落格 " + patterns[4]).catch(() => []),
  ];
  if (
    ![...official, ...maps, ...reviews.flat()].some((x) =>
      x.url.startsWith("https://ifoodie.tw/"),
    )
  ) {
    await new Promise((resolve) => setTimeout(resolve, 1100));
    reviews.push(await run(6));
  }
  return [...official, maps, ...reviews].flat();
}
