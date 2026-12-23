# 內建示範影像資產說明（Bundled Sample Assets）

本目錄存放供首次啟動展示與自動化測試使用的兩張範例圖片：

| 檔案 | 尺寸 | 建立時間 | 來源與憑證 | 用途 |
| :--- | :---: | :---: | :--- | :--- |
| `sample-coffee-still-life.jpg` | `864 × 1152` | 2026-12-22 | Google AI 生成（內嵌 `Google C2PA Media Services` `c2pa.claim.v2` 憑證） | 藝廊攝影海報模板（`gallery-poster`）範例圖 |
| `sample-camellia-ink.jpg` | `864 × 1152` | 2026-12-22 | Google AI 生成（內嵌 `Google C2PA Media Services` `c2pa.claim.v2` 憑證） | 季節插畫金句海報模板（`botanical-poster`）範例圖 |

## 開源／npm 正式發行前注意事項

1. **目前狀態**：兩張圖皆非取自第三方攝影師或圖庫，無直接侵權疑慮；目前保留原檔與完整 C2PA 內容憑證。
2. **發行前二選一決策**：
   - **方案 A（沿用現有 AI 示範圖）**：在專案根目錄 `README.md` 與 `LICENSE` 明確標註 `assets/` 內示範圖為 AI 生成素材，且維持原始檔案不移除 C2PA 憑證。
   - **方案 B（追求 100% 明確公有領域授權）**：於公開發布前替換為明確標註 **CC0 / Public Domain** 的素材（例如 Smithsonian Open Access 或 Biodiversity Heritage Library 的古董植物銅版畫＋CC0 攝影作品），並於此檔補上原始出處連結與授權標示。
