<div align="center">

# eink-board

**On for reading. Off for living.**  
*A reader when on. A quiet statement when off.*

開著是閱讀，關著是生活。  
喚醒時是閱讀器，休眠時是安靜的態度。

<p>
  <a href="https://www.npmjs.com/package/eink-board"><img src="https://img.shields.io/npm/v/eink-board?style=flat-square&color=141414" alt="npm version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-141414?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D24-141414?style=flat-square" alt="Node.js >= 24" />
  <img src="https://img.shields.io/badge/device-Kobo%20E--Ink-5E5952?style=flat-square" alt="Device: Kobo E-Ink" />
  <img src="https://img.shields.io/badge/engine-Typst%20%2B%20Sharp-5E5952?style=flat-square" alt="Engine: Typst + Sharp" />
</p>

---

Zero-dependency local letterpress studio for Kobo e-ink screensaver boards.

<p>
  <img src="https://raw.githubusercontent.com/thomson1973/eink-board/main/docs/screenshots/hero-botanical.jpg" alt="eink-board 休眠待機卡實景示意：歲時茶花海報" width="100%" />
</p>

</div>

## 為什麼做 eink-board？

與一般休眠後只剩一片黑鏡的螢幕不同，電子紙在**關機與休眠時依然以零耗電維持顯影**。  
`eink-board` 是一座運行於本機的電子紙桌卡活版印刷台：開機時它陪你閱讀，休眠時它化身廚房流理台的食譜卡、書桌上的專注日頁、採買清單、藝廊攝影海報，或是剛剛在 Kobo 上劃下的那句書摘。

## 核心特色

- **零外部 CLI 依賴**：內建 Typst 編譯引擎（`@myriaddreamin/typst-ts-node-compiler`）、SVG 光柵化（`@resvg/resvg-js`）與 Sharp 影像處理，不需額外安裝 `typst` 或 headless 瀏覽器。
- **活版印刷質感與即時預覽**：支援 1-bit Atkinson 抖動點陣與 16 階灰階渲染（含單圖抖動 LRU 快取）、實掃像素對齊條碼（台灣手機載具 Code 39／Code 128）與零依賴向量 QR Code、單頁溢位紅線警示，以及擬真 Kobo Carta 機框預覽。
- **印刷台 × 書摘庫雙工作區**：
  - **印刷台（Studio）**：分為「卡片庫 Library」（依模板類別手風琴分組，並支援「常用釘選」置頂）與「輪播組 Deck」，支援單卡部署或多卡隨機輪播。
  - **書摘庫（Reading Notes Vault）**：直接讀取已連接 Kobo 的劃線與筆記，星號標記、補充註解後，一鍵批次轉製為活版書摘卡。
- **零侵入式 Kobo USB 同步**：
  - 自動偵測機型與螢幕解析度，並健檢 Kobo `[PowerOptions]` 待機設定。
  - 首次印製自動冪等備份 `.kobo/screensaver/` 原始待機圖，隨時可一鍵還原。
  - 寫入後自動清理 macOS `._*` 資源檔、進行 SHA-256 校驗，並支援安全退片（拔線即看）。
  - 未連接 Kobo 時亦可自由排版並匯出 1:1 灰階 PNG、向量 PDF、結構化 Markdown 或單檔離線 HTML。
- **設定中心與雙層次資料可攜（Zero Lock-in）**：
  - **設定中心**：統一管理預設預覽機型、退片偏好、書摘轉卡樣式、本機資料目錄容量統計與 SQLite 自動備份快照（支援 `EINK_BOARD_HOME` 自訂目錄與版本化無損升級）。
  - **系統可讀封存檔（`.zip`）**：一鍵打包所有卡片、書摘、SHA-256 去重原圖與可攜設定，匯入時提供 Dry-run 差異預覽、安全合併／完整還原與寫入前自動 DB 備份。
  - **人可讀匯出（Markdown / HTML / PDF）**：單卡支援 PNG、內建 Typst 零依賴向量 PDF、Markdown（附 YAML frontmatter）與單檔離線 HTML；整庫支援依模板分資料夾的 Obsidian / Notion 相容 Markdown 壓縮包（含 `assets/` 原圖與書摘庫）與單檔離線 HTML 合集。

## 內建七款活版模板

<p align="center">
  <img src="https://raw.githubusercontent.com/thomson1973/eink-board/main/docs/screenshots/showcase-templates.png" alt="eink-board 六款活版模板 1:1 電子紙實際渲染總覽" width="100%" />
  <br />
  <sub>以上六款模板皆為 <code>eink-board</code> 內建 Typst + Atkinson 抖動引擎之 1:1 實際輸出（Kobo Clara 2E 300 PPI，搭配策展開源字型包）；另有第 7 款 <code>freeform</code> 自由版型畫布可供積木式自由組版。</sub>
</p>

| 模板 ID | 名稱 | 設計隱喻 | 適用場景 |
| :--- | :--- | :--- | :--- |
| `recipe-kitchen` | 廚房高對比食譜卡 (`Kitchen Recipe Card`) | 料理書索引卡 | 50cm 流理台遠距掃讀、雙欄食材與步驟時間標記 |
| `focus-card` | 書桌專注工作卡 (`Analog Focus Card`) | 極簡文具日頁 | 大字襯線日曆搭配 3–4 件今日焦點任務 |
| `market-receipt` | 熱感紙採買便條 (`Thermal Market Receipt`) | 獨立選物店收據 | 等寬字體、分區勾選框與可實掃向量條碼（裝飾／手機載具 Code 39／通用 Code 128／隱藏） |
| `gallery-poster` | 藝廊展覽攝影海報 (`Gallery Exhibition Poster`) | 美術館展卡海報 | 攝影作品裝裱版面，支援 Atkinson 點陣／16 階灰階切換 |
| `botanical-poster` | 季節插畫金句海報 (`Botanical Quote Poster`) | 活版印刷歲時海報 | 白底水墨／植物插畫自動吸白融合，搭配節氣金句 |
| `reading-excerpt` | 活版書摘筆記卡 (`Ex Libris Reading Excerpt`) | 精裝書扉頁書摘 | 純文字大留白排版，支援從 Kobo 書摘庫直接轉卡 |
| `freeform` | 自由版型工作台 (`Freeform Studio`) | 活版積木工坊 | 拖曳堆疊 10 類積木（文字、多圖、左直線引文框、鍵值列、清單、日期時間、實掃條碼、QR Code、分隔線、固定／彈性留白），自訂紙面風格（白紙黑墨／深墨反白）、框線、邊距、對齊與頁首頁尾（內建 5 組起始範本，含手寫標語） |

### 自由版型印刷台介面

<p align="center">
  <img src="https://raw.githubusercontent.com/thomson1973/eink-board/main/docs/screenshots/studio-freeform.png" alt="eink-board 自由版型印刷台介面：左側卡片庫、中央積木編輯器與右側 Kobo Clara 2E 擬真即時預覽" width="100%" />
  <br />
  <sub>Web 印刷台實機畫面：左側卡片庫手風琴分組與常用釘選、中央 10 類自由版型積木編輯器（含多圖 1-bit／16 階灰階抖動控制），右側即時渲染 Kobo Clara 2E 300 PPI 擬真預覽（圖文混排＋點線鍵值參數表＋引文框＋像素對齊 QR Code）。</sub>
</p>

## 快速開始

### 環境需求

- **Node.js `>= 24.0.0`**

### 一行直接啟動（推薦）

```bash
npx eink-board
```

或全域安裝後隨時使用 `eink-board` 指令：

```bash
npm install -g eink-board
eink-board
```

### 從原始碼建置與開發

```bash
npm install
npm run build
npm start
```

開發模式（同時啟動伺服器監看與 Vite 前端熱重載）：

```bash
npm run dev
```

## CLI 指令

可透過 `npx eink-board` 或全域安裝後的 `eink-board` 直接操作：

```bash
eink-board [--port=3210] [--no-open]   # 啟動本機 Web UI 印刷台
eink-board status                      # 檢查已連接的 Kobo 閱讀器與待機設定
eink-board deploy <png...> [--eject]   # 直接部署圖片至 Kobo .kobo/screensaver/
eink-board restore [--eject]           # 一鍵還原首次備份的原始待機圖
eink-board eject                       # 安全退片（macOS / Windows / Linux）
eink-board fonts install               # 下載並驗證策展開源字型包至 ~/.eink-board/fonts
eink-board export [path.zip]           # 匯出完整系統可讀封存檔（.zip）
eink-board import <path.zip> [--mode=merge|replace] [--conflict=keep-newer|skip|duplicate] [--dry-run] [--no-settings]
                                       # 從封存檔匯入資料（預設安全合併，寫入前自動備份 DB）
```

## Kobo 待機圖生效條件與支援機型

要在 Kobo 休眠時顯示自訂待機圖，裝置端須符合以下兩項原生條件：

1. 於 Kobo「**設定 → 省電和隱私權設定**」開啟「**顯示目前正在閱讀**」與「**顯示全螢幕書封**」。
2. 閱讀器內須至少有一本「**閱讀中**」的書籍，休眠時系統才會以 `.kobo/screensaver/` 內的圖片取代書封。

內建機型解析度對照涵蓋 **Kobo Clara HD / 2E / BW / Colour**（6"）、**Libra H2O / 2 / Colour**（7"）、**Aura H2O Edition 2**（6.8"）、**Forma / Sage**（8"）、**Elipsa / 2E**（10.3"）與 **Nia**（6"）。

> 已於 **macOS 與 Windows** 實機驗證 USB 掛載偵測、印製與安全退片（Linux 亦支援 `/run/media`、`/media`、`/mnt` 偵測與 `umount`）；未連接閱讀器時，所有平台皆可透過 Web UI 預覽並下載 1:1 灰階 PNG 手動複製。

## 開發指令

```bash
npm run dev        # 啟動前後端開發環境
npm run typecheck  # 執行 server 與 web TypeScript 型別檢查
npm test           # 執行測試套件（API、SQLite、渲染引擎、Kobo 同步）
npm run build      # 建置 dist/server 與 dist/web
```

## 路線圖（Roadmap）

後續規劃（含資料庫向後相容策略、設定中心、雙層次匯出／匯入、積木式自由版型與跨裝置同步）詳見 [`docs/roadmap.md`](docs/roadmap.md)。

## 授權與第三方資源聲明（License & Attributions）

### 專案授權

本專案原始碼採用 **[MIT License](LICENSE)** 釋出。

### 內建示範影像與 README 示意場景（AI 生成素材說明）

`assets/` 目錄中的兩張初始展示圖片僅供首次啟動預覽與自動化測試使用，皆為 **Google AI 生成之示範素材**（保留原始 `Google C2PA Media Services` 內容憑證，非取自第三方攝影師或圖庫），使用者可隨時於印刷台上傳並替換為自己的攝影或插畫作品：

- `assets/sample-coffee-still-life.jpg` — `gallery-poster` 藝廊攝影海報範例圖
- `assets/sample-camellia-ink.jpg` — `botanical-poster` 季節插畫金句海報範例圖

詳細規格與憑證資訊見 [`assets/README.md`](assets/README.md)。

此外，本頁頂部情境主圖（`docs/screenshots/hero-botanical.jpg`）之桌面光影與無品牌極簡電子紙閱讀器背景為 AI 生成之示意場景，螢幕內顯示之茶花海報、六款模板總覽（`docs/screenshots/showcase-templates.png`）與自由版型印刷台介面（`docs/screenshots/studio-freeform.png`）皆為 `eink-board` 引擎與 Web 印刷台 100% 實際輸出。

### 策展開源字型包（SIL OFL 1.1）

字型皆採 **SIL Open Font License 1.1** 開源授權，於執行期按需下載至本機 `~/.eink-board/fonts/`（不直接打包進程式碼或發行套件中）；未下載前會自動降級使用系統字型：

- **[Noto Serif CJK TC & Noto Sans CJK TC](https://github.com/notofonts/noto-cjk)** — SIL OFL 1.1
- **[EB Garamond](https://github.com/octaviopardo/EBGaramond12)** — SIL OFL 1.1
- **[IBM Plex Mono](https://github.com/google/fonts/tree/main/ofl/ibmplexmono)** — SIL OFL 1.1
- **[辰宇落雁體 2.0 (ChenYuluoyan 2.0 Thin)](https://github.com/Chenyu-otf/chenyuluoyan_thin)** — SIL OFL 1.1

### 核心第三方相依套件

| 套件 | 用途 | 授權 |
| :--- | :--- | :---: |
| [`@myriaddreamin/typst-ts-node-compiler`](https://github.com/Myriad-Dreamin/typst.ts) | 內嵌 Typst 活版排版引擎 | Apache-2.0 |
| [`@resvg/resvg-js`](https://github.com/yisibl/resvg-js) | 高精度 SVG 光柵化 | MPL-2.0 |
| [`sharp`](https://sharp.pixelplumbing.com/) | 影像縮放、灰階與電子紙抖動處理 | Apache-2.0 |
| [`hono`](https://hono.dev/) & [`@hono/node-server`](https://github.com/honojs/node-server) | 本機 HTTP API 與靜態服務 | MIT |
| [`zod`](https://zod.dev/) | 模板資料結構驗證 | MIT |
| [`fflate`](https://github.com/101arrowz/fflate) | 輕量無依賴 ZIP 封存與 Markdown 合集打包 | MIT |
| [`react`](https://react.dev/) & `react-dom` | Web 印刷台互動介面 | MIT |
| [`tailwindcss`](https://tailwindcss.com/) | Web UI 樣式系統 | MIT |
| [`lucide-react`](https://lucide.dev/) | 介面線條圖示 | ISC |
