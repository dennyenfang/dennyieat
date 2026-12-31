import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { fees } from "../public/shared.js";
assert.deepEqual(
  [null, 0, 1, 300, 301].map((cork) => fees({ cork })[0]),
  [
    undefined,
    "免開瓶費",
    "低開瓶費 $1／瓶",
    "低開瓶費 $300／瓶",
    "開瓶費 $301／瓶",
  ],
);
const env = Object.fromEntries(
  readFileSync(".dev.vars", "utf8")
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split("=")),
);
const browser = await chromium.launch({ channel: "msedge" });
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => console.log(e.message));
  p.on("dialog", (d) => d.accept());
  const url = process.env.TEST_PORT
    ? "http://127.0.0.1:" + Number(process.env.TEST_PORT)
    : "http://127.0.0.1:8787";
  assert.equal((await p.request.get(url + "/api/restaurants")).status(), 401);
  await p.goto(url);
  await p.fill("#friendNick", "測試暱稱");
  await p.fill("[name=password]", env.PASSCODE.toUpperCase());
  await p.click(".primary");
  await p.waitForSelector(".row");
  console.log("餐廳數", await p.locator(".row").count());
  await p.click('nav a[href="/visited"]');
  assert.equal(await p.innerText("h1"), "丹尼親訪");
  assert.equal(await p.locator("[data-star]").count(), 0);
  await p.click(".row a");
  await p.waitForSelector("#copy");
  await p.goto(url + "/visited");
  await p.waitForSelector(".row");
  assert.equal(
    (await p.request.get(url + "/api/admin/submissions")).status(),
    403,
  );
  await p.goto(url + "/recommend#muse?name=測試&cork=300&glass=0");
  assert.equal(
    await p.locator("[name=nick], #editNick, #switch, #ownerSwitch").count(),
    0,
  );
  assert.equal(await p.locator("#editor .muse textarea").count(), 0);
  assert.equal(await p.inputValue("[name=name]"), "測試");
  assert.equal(await p.inputValue("[name=cork]"), "300");
  assert.equal(await p.inputValue("[name=glass]"), "0");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  console.log("Muse 草稿通過");
  await p.goto(url + "/admin");
  assert.equal(await p.locator("[name=user]").count(), 0);
  await p.fill("[name=password]", env.ADMIN_PASSCODE);
  await p.click(".primary");
  await p.click("#edit0");
  await p.waitForSelector("#edit");
  console.log("通關、丹尼親訪、詳細頁、權限及後台通過");
} finally {
  await browser.close();
}
