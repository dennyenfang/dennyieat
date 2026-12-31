# 丹尼老饕｜Denny's Gourmet

原生 JavaScript、Workers 靜態資產、D1 及私有 R2。詳見 [需求](DennyIEat_Requirements.md)。

## 本機

Node 24 執行 npm ci。建立不納入 Git 的 .dev.vars，分別設定 PASSCODE、ADMIN_USER、ADMIN_PASSWORD。執行 npx wrangler d1 migrations apply dennyieat-db --local 及 npm run dev。使用 npm test 驗證權限與交易。另可在已建資料的本機站台執行 node tests/check.mjs 做 Edge 測試。

## 正式部署

1. 使用 Wrangler 登入，確認帳戶、iproom.com 網域、DNS、額度以及既有同名資源。
2. 設定檔目前綁定正式 dennyieat-db，尚未開通 R2。建立 dennyieat-images 後取消 r2_buckets 註解。不同環境請分開配置。
3. 執行 npx wrangler d1 migrations apply dennyieat-db --remote。僅在新資料庫執行一次私有的初始資料 SQL。
4. 正式 PASSCODE、ADMIN_USER、ADMIN_PASSWORD 透過 Wrangler secrets 設定。切勿沿用測試值。執行 npm run deploy。正式網域已配置在 routes。
5. 驗證 HTTPS、未登入讀取回應 401、分享通關、後台與照片權限。

## 測試版範圍

已含清單、收藏、分享、詳細資訊、推薦、後台、審核、版本檢查、照片與通知待送表。地區目前由已建資料產生。手機可開啟 Muse 草稿連結。自動串接尚未啟用，案件需從後台查看。詳見 [MUSE API](docs/MUSE_API.md)。AI、Excel、完整備份還原、完整品牌及安裝驗收尚待完成。

## 台灣店家搜尋
public/places 為公開地圖衍生資料庫，© OpenStreetMap contributors，依 ODbL 1.0 提供。資料與私人清單分開。使用 Geofabrik Taiwan OSM PBF，安裝 osm-pbf-parser@2.3.0 後執行 node scripts/build-places.cjs taiwan-latest.osm.pbf 重建。此舊索引已停用。新搜尋流程見 docs/MUSE_API.md。

## Muse
手機連接器規格為 /muse.json。多家用頓號分隔，指定「友善推薦」或「丹尼親訪」，每家分別確認。朋友的新店核准後固定為「友善推薦」。
後台可建立提醒專用金鑰，僅用於 /alerts.json 描述的 GET /api/review-count。撤銷或重新產生會停用舊金鑰。此功能需由 Muse 支援安全儲存 Bearer 金鑰、設定定期任務，與即時通知接收端相互獨立。
地點索引建立後執行 python scripts/districts.py .tools/town.zip，從內政部國土測繪中心鄉鎮市區界線 TOWN_MOI_1120317 補齊行政區。來源 https://data.gov.tw/dataset/7441 。
