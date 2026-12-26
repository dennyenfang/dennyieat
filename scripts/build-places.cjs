// Run with NODE_PATH pointing at osm-pbf-parser 2.3.0.
const fs = require("node:fs"),
  parse = require("osm-pbf-parser"),
  places = [];
const out = "public/places/";
const types = new Set([
  "restaurant",
  "fast_food",
  "food_court",
  "cafe",
  "ice_cream",
  "bar",
  "pub",
]);
const write = (file, data) =>
  fs.writeFileSync(out + file + ".json", JSON.stringify(data));
fs.createReadStream(process.argv[2])
  .pipe(parse())
  .on("data", (batch) => {
    for (const o of batch) {
      const t = o.tags;
      if (!t || !types.has(t.amenity)) continue;
      const name = t["name:zh-Hant"] || t["name:zh"] || t.name;
      if (!name) continue;
      const city = t["addr:city"] || "",
        district = t["addr:district"] || t["addr:town"] || "",
        street = t["addr:street"],
        num = t["addr:housenumber"] || "";
      const address =
        t["addr:full"] ||
        (street
          ? city + district + street + num + (/^\d+$/.test(num) ? "號" : "")
          : "");
      const alias = Array.from(
        new Set(
          [t.brand, t.name, t["name:en"], t.alt_name].filter(
            (x) => x && x !== name,
          ),
        ),
      ).join(" ");
      places.push({
        name,
        alias,
        branch: t.branch || "",
        address,
        city,
        district,
        phone: t["contact:phone"] || t.phone,
        hours: t.opening_hours,
        booking: [
          t["reservation:website"],
          t["reservation:url"],
          t["contact:reservation"],
          t.reservation,
        ].find((x) => /^https:\/\//.test(x)),
        refs: o.refs,
        lat: o.lat,
        lng: o.lon,
        kind: t.amenity,
        cuisine: t.cuisine,
        osm: o.type[0] + o.id,
      });
    }
  })
  .on("end", () => {
    const coords = new Map();
    for (const p of places)
      for (const ref of p.refs || []) coords.set(ref, null);
    fs.createReadStream(process.argv[2])
      .pipe(parse())
      .on("data", (batch) => {
        for (const n of batch)
          if (n.type === "node" && coords.has(n.id))
            coords.set(n.id, [n.lat, n.lon]);
      })
      .on("end", () => {
        for (const p of places) {
          if (!p.refs) continue;
          const points = [...new Set(p.refs)]
            .map((k) => coords.get(k))
            .filter(Boolean);
          if (points.length) {
            const avg = (i) =>
              Number(
                (
                  points.reduce((sum, v) => sum + v[i], 0) / points.length
                ).toFixed(7),
              );
            p.lat = avg(0);
            p.lng = avg(1);
          }
          delete p.refs;
        }
        save();
      });
  });
function save() {
  fs.mkdirSync(out, { recursive: true });
  places.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const index = places.map((p) => [p.name, p.alias, p.branch]);
  write("index", index);
  for (let i = 0; i < places.length; i += 1000)
    write(i / 1000, places.slice(i, i + 1000));
  console.log(
    index.length,
    places.find((p) => p.name.includes("鼎泰豐")),
  );
}
