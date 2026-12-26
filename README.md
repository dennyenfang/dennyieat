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

已含清單、收藏、分享、詳細資訊、推薦、後台、審核、版本檢查、照片與通知待送表。地區目前由已建資料產生。手機可貼上 MUSE 回覆。自動串接尚未啟用，案件需從後台查看。詳見 [MUSE API](docs/MUSE_API.md)。AI、Excel、完整備份還原、完整品牌及安裝驗收尚待完成。
