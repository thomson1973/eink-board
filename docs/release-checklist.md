# eink-board 公開開源與 npm 發行前檢查清單

本清單彙整從 PoC 與 MVP 階段累積、正式對外開源（GitHub）或發布 npm（`npx eink-board`）前必須逐項確認的事項。

---

## 1. 資產與字型授權合規
- [ ] **示範影像資產（[`assets/README.md`](../assets/README.md)）**：
  - 現有 `sample-coffee-still-life.jpg` 與 `sample-camellia-ink.jpg` 為 Google AI 生成圖（含 C2PA 憑證）。
  - 發行前確認要 **(A)** 保留並於根目錄 `README.md` 明確標示為 AI 生成範例圖（保留 C2PA 憑證），或 **(B)** 替換為明確 **CC0 / Public Domain** 授權素材並註明出處。
- [ ] **策展開源字型包（`server/render/fonts.ts`）**：
  - 確認 `Noto Serif CJK TC`、`Noto Sans CJK TC`、`EB Garamond`、`IBM Plex Mono` 皆採 SIL OFL 1.1 授權，並於專案 `README.md` 列出各字型來源與授權聲明（字型於執行期下載至 `~/.eink-board/fonts/`，不直接打包進 npm tarball）。
- [ ] **專案本體授權檔**：新增根目錄 `LICENSE`（如 MIT）與使用者導向的 `README.md`。

## 2. npm 打包與 `npx` 體驗檢查
- [ ] 確認 `package.json` 的 `files` 白名單只納入 `bin`、`dist`、`assets`、`server/templates/typst`（排除 `docs/`、`.kobo-backup/`、`test/` 等開發與本機檔案）。
- [ ] 執行 `npm pack --dry-run` 檢視實際發布內容與壓縮體積，確認無任何個人資料、備份檔或序號外洩。
- [ ] 確認在乾淨環境（Node.js 24+，無 `typst` CLI、無瀏覽器截圖工具）可透過 `npx eink-board` 一鍵啟動。

## 3. 跨平台與裝置驗證
- [ ] **macOS**：已實機驗證 Kobo Clara 2E（`/Volumes/KOBOeReader`、`.kobo/version`、`[PowerOptions]`、冪等備份、單卡／輪播部署、寫後清除 `._*`、SHA-256 驗證、一鍵還原、`diskutil eject`）。
- [ ] **Windows / Linux（發行前補強）**：補齊 USB 磁碟掛載偵測路徑（Windows 磁碟機代號掃描、Linux `/media` & `/run/media`）與對應安全退片指令。
- [ ] **多螢幕尺寸抽測**：除 Clara 6"（`1072×1448`）外，確認 Libra 7"（`1264×1680`）與 Sage 8"（`1440×1920`）版面視覺平衡。
