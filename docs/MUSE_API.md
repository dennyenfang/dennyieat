# MUSE 串接草案

手機可以使用 [貼上回覆](https://dennyieat.iproom.com/recommend#muse)。原文在裝置解析，使用者自行核對後送件。

## 伺服器對接

尚未取得 MUSE 端介面，以下為丹尼老饕提供的合約。正式站未設定 MUSE 金鑰時拒絕 MUSE 請求，不會發送通知。

MUSE 後端可使用 src/muse.js 的 signedRequest(url, actor, secret, payload) 產生 Request，再以 fetch 送出。actor 必須取自已驗證的登入身分。禁止採用對話文字、模型輸出或好友暱稱作為身分。朋友、管理員、通知各自以不同的隨機密鑰簽章，僅存於服務端。以 Worker Secrets 配置 MUSE_ADMIN_ID、MUSE_FRIEND_SECRET、MUSE_ADMIN_SECRET、MUSE_NOTIFY_SECRET、MUSE_NOTIFY_URL。密鑰至少 32 個字元。只在核對接收端後啟用。

根路徑為 /api/muse/。簽章細節與測試分別見 src/muse.js 和 tests/worker.test.js。時間容差五分鐘。每次重試使用新 nonce 和時間，保留同一業務 requestId。

| 方法 | 路徑 | 用途 |
|---|---|---|
| POST | submissions | 朋友或丹尼送件。必填 requestId、name、nick，選填 type（推薦、補充、錯誤回報）、target（既有店家 ID）、branch、address、comment、cork、glass |
| GET | restaurants | 丹尼查詢店家及版本 |
| GET | admin/submissions | 丹尼查詢待審與暫存案件，data 為 JSON 字串，含私人資料 |
| POST | admin/save | 丹尼確認發布。新增需 requestId，核准需 caseId，修改需 id 和 version。送出完整店家欄位及 source，不能只傳變動欄位 |
| POST | admin/decision | id 和 status（拒絕或暫存） |
| POST | admin/retry | id 為待重送案件 |

requestId 使用 8 到 100 個英數字、底線或連字號。重送相同送件回傳原案件 id。衝突回傳 409 時重新讀取，不能自動覆蓋。

## 通知

每一筆新案件以相同簽章格式 POST 到指定 HTTPS 端點，內容僅含 id、name、type、review。接收端需驗證簽章、時間、收件者及 nonce，按 id 去重並回覆 2xx JSON，包含相同 id。逾時或不符時保留案件，後台可手動重送。開通前累積案件不自動補發。

## Muse 管理草稿
使用 /muse.json 1.2.0 的 createRestaurantDraft，name 為現有店名，action 為 edit 或 delete。編輯時以 changes 物件傳入擬更動的欄位。回傳的 reviewUrl 只打開網站，需管理者選擇店家並確認才寫入。連結中僅應包含可分享的店家資料。一般使用者無法藉此取得店家紀錄或執行操作。

刪除會移除品牌及全部分店標籤，保留異動歷程和送審紀錄。要暫時隱藏請選下架，要移除個別分店請編輯標籤。

## 手機推薦 1.3.0

POST /api/draft 只需傳入 {"name":"鼎泰豐"}。單店查詢回傳公開圖資候選 candidates（最多六筆）及推薦連結，查無結果仍可用 reviewUrl 開啟草稿。多店依序在網頁搜尋。請勿要求補填資料或將案件視為已送出。通關後才能比對站內資料，朋友點送審，管理者確認發布。更新 public/places 後執行 node scripts/place-pages.mjs 重建頁面索引。
