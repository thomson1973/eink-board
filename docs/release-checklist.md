# eink-board 公開開源與 npm 發行前檢查清單

本清單彙整從 PoC 與 MVP 階段累積、正式對外開源（GitHub）或發布 npm（`npx eink-board`）前必須逐項確認的事項。

---

## 1. 資產與字型授權合規
- [x] **示範影像資產（[`assets/README.md`](../assets/README.md)）**：
  - 採方案 A：保留兩張 Google AI 生成示範圖（維持原檔與 C2PA 憑證），並於根目錄 `README.md` 明確標示用途與來源。
- [x] **策展開源字型包（`server/render/fonts.ts`）**：
  - 已確認 `Noto Serif CJK TC`、`Noto Sans CJK TC`、`EB Garamond`、`IBM Plex Mono` 皆採 SIL OFL 1.1 授權，並於根目錄 `README.md` 列出字型來源與授權聲明（字型於執行期按需下載至 `~/.eink-board/fonts/`，不打包進 npm tarball）。
- [x] **專案本體與第三方授權**：
  - 已新增根目錄 MIT `LICENSE`、使用者導向 `README.md`（含第三方相依套件授權表），並補上 `package.json` 的 `"license": "MIT"`。

## 2. GitHub 與 npm 打包／`npx` 體驗檢查
- [x] 確認 `package.json` 的 `files` 白名單只納入 `bin`、`dist`、`assets`、`server/templates/typst`（排除 `docs/`、`.kobo-backup/`、`test/` 等開發與本機檔案）。
- [x] 執行 `npm pack --dry-run` 檢視實際發布內容與壓縮體積（69 檔，約 1.1 MB），確認無個人資料、備份檔或序號外洩。
- [x] 補齊 `package.json` 的 `author`、`keywords` 與 `prepublishOnly` 防呆腳本，並修正 CLI `eject` 漏寫 `await` 問題。
- [x] 建立 GitHub repository（`thomson1973/eink-board`），並補上 `package.json` 的 `repository`、`homepage`、`bugs` 欄位。
- [x] 以 `npm pack` 產生的 `.tgz` 在乾淨 Windows 環境（Node.js 24+，無 `typst` CLI）實測 `npx` 啟動、偵測、印製與退片通過。
- [x] 確認 npm registry 上 `eink-board` 名稱可用（`GET https://registry.npmjs.org/eink-board` 回傳 `404 Not Found`）。
- [x] 首次 `npm publish`（`eink-board@0.1.0`）完成，並已於 `README.md` 補上 npm 版本 badge 與 `npx eink-board` 快速啟動指令。

## 3. 跨平台與裝置驗證
- [x] **macOS**：已實機驗證 Kobo Clara 2E（`/Volumes/KOBOeReader`、`.kobo/version`、`[PowerOptions]`、冪等備份、單卡／輪播部署、寫後清除 `._*`、SHA-256 驗證、一鍵還原、`diskutil eject`）。
- [x] **Windows**：已補齊磁碟機代號掃描（`D:\`–`Z:\`）、PowerShell `Shell.Application` 安全退片與 Windows ESM `file://` 載入，並於 Windows VM 實機驗證偵測、印製與退片通過（Linux 亦已補齊掛載路徑偵測與 `umount`）。
- [ ] **多螢幕尺寸與彩色機型驗證**：
  - [x] 已補齊 6 款模板在 Libra 7"（`1264×1680`）、Sage 8"（`1440×1920`）與 Elipsa 10.3"（`1404×1872`）的自動化防溢位測試（24 組全數通過）。
  - [x] 實機抽測手邊機型（Clara 2E / Clara Colour / Libra Colour / Elipsa）的 USB 辨識、版面比例與彩色電子紙（Kaleido 3）灰階／Atkinson 顯示效果（已針對 Elipsa 10.3" 校正海報左右齊寬與圖文留白）。
