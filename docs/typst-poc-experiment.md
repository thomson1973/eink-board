# Typst 電子紙看板渲染 PoC 實驗紀錄

> 日期：2026-12-18（2026-12-22 更新：新增影像類模板與 1-bit Atkinson 抖動驗證；2026-12-23 更新：完成 Kobo Clara 2E 實機視覺校準與 USB 同步全流程驗證）  
> 實驗目標：驗證以 **Typst + Node.js** 作為零侵入 Kobo 電子紙看板（`.kobo/screensaver/`）的核心渲染管線，實際評估開發手感、中文字型、高質感排版、單頁溢位偵測與實務踩坑。

---

## 1. 背景與專案核心原則

本專案希望將手邊的 Kobo 電子紙閱讀器，在不改機、不走 SSH、不影響日常閱讀的前提下，透過原生休眠／關機自訂畫面（`.kobo/screensaver/`）與 USB 磁碟同步，化身為「零耗電、高質感的桌邊與廚房靜態紙卡」。

專案貫穿三項核心原則：**簡約、質感、生活**。

- **產品定位（「電子紙桌卡印刷台」而非全功能筆記軟體）**：
  - 背後為本機 Node.js 應用服務，區分**持久化卡片庫**（食譜管理、常用清單、收藏卡片）與**一次性隨手 Memo**（採買清單、當日便條）。
  - 價值不在與手機 App 拼功能多寡，而在提供手機做不到的「安靜、有限、無干擾」實體紙卡儀式感。
- **發行體驗**：必須支援 `npx` / `npm install` 直接啟動，不要求使用者額外安裝系統工具（如 `typst` CLI、Rust 或無頭瀏覽器）。
- **質感優先**：允許模板開發保有適度技術門檻以維持視覺品質；每個模板皆對應明確的**實體紙品隱喻**（料理書索引卡、極簡手帳日頁、熱感紙收據、藝廊海報等），避免流於「工程師灰階儀表板」。

---

## 2. 渲染引擎選型脈絡

| 候選方案 | `npx` 零依賴友善度 | 出版級排版質感 | 單頁溢位偵測 | 備註與取捨 |
| :--- | :---: | :---: | :---: | :--- |
| **Typst（Node binding）+ `resvg` + `sharp`** | **極佳** | **極高** | **原生精準** | 預編譯 npm 二進位、全平台像素一致、編譯 30–60ms；缺點為中文直排弱（本案可捨棄） |
| **HTML/CSS + 本機 Chrome + `sharp`** | 良好（依賴系統瀏覽器） | 極高 | 需自行量測 DOM | 支援 CSS 全特性與直排；但對純 Safari/無桌面環境需 fallback |
| **Satori + `resvg` + `sharp`** | 極佳 | 中高 | 較難 | 僅支援 Flexbox 子集，無 CSS Grid，不直接吃 `.ttc` 字型 |
| **純手寫 SVG + `resvg`** | 極佳 | 視手刻功力 | 需手動算字寬 | 適合單一固定儀表板（如裝置端 Rust 執行檔），但多樣板與長文自動換行維護成本過高 |

基於「零外部環境依賴、像素確定性、印刷感預設審美高、可精準偵測單頁溢位」，本次 PoC 優先實測 **Typst 路線**。

---

## 3. PoC 技術管線與環境

### 實驗環境
- 作業系統：macOS（Apple Silicon `darwin-arm64`）
- 執行環境：Node.js `v24.24.0`（已於 [`.nvmrc`](../.nvmrc) 鎖定 `24`）、pnpm `10.17.0`
- 系統未安裝 `typst` CLI（完整驗證純 npm 發行體驗）

### 核心套件（[`package.json`](../package.json)）
- `@myriaddreamin/typst-ts-node-compiler@0.7.0`（預編譯原生二進位約 22.2 MB，`pnpm install` 總計 4.9 秒完成）
- `@resvg/resvg-js@2.6.2`
- `sharp@0.35.6`

### 渲染流程（[`src/render-poc.mjs`](../src/render-poc.mjs)、[`src/image-dither.mjs`](../src/image-dither.mjs)）

```mermaid
flowchart LR
    A["JSON 資料 + 裝置規格"] --> B["Typst NodeCompiler\n(sys.inputs 注入)"]
    I["照片 / 插畫來源"] --> J["Sharp cover 裁切\n+ 1-bit Atkinson / 16階抖動"]
    J -- "compiler.mapShadow()\n純記憶體虛擬檔" --> B
    B --> C{"numOfPages > 1 ?"}
    C -- "是" --> D["回報單頁溢位警示"]
    C -- "否" --> E["plainSvg()\n文字已轉向量路徑"]
    E --> F["Resvg 光柵化\n精準 fitTo 裝置寬度\n(loadSystemFonts: false)"]
    F --> G["Sharp 後處理\nflatten 白底 + 1ch 8-bit 灰階 PNG"]
    G --> H["Kobo .kobo/screensaver/ PNG"]
```

**關鍵技術亮點**：
1. 透過 `inputs: { data: JSON.stringify(...) }` 與 Typst 內建 `json(bytes(sys.inputs.data))` 直接傳資料，完全不產生暫存檔。
2. 影像資產經 `sharp` `cover` 裁切與抖動後，直接透過 `compiler.mapShadow(absShadowPath, pngBuffer)` 以記憶體虛擬檔傳給 Typst `#image("/__shadow/...")`，編譯完立即 `compiler.unmapShadow()` 釋放，全程**零磁碟暫存檔**。
3. 頁面與影像槽位尺寸以實體物理吋定義：`width: (px / device.ppi) * 1in`，讓模板內所有 `pt` 字級對應真實印刷大小，且讓 1-bit 抖動網點嚴格 1:1 對齊電子紙像素。
4. Typst 的 `plainSvg()` 已將文字轉成向量 `<path>`，交給 `@resvg/resvg-js` 光柵化時可直接設 `loadSystemFonts: false`，省去二次字型掃描。

---

## 4. 實驗樣張與實測數據

目標裝置：Kobo Clara 2E / BW（`1072 × 1448 px`，`300 PPI`，實體尺寸約 `9.1 × 12.3 cm`）。

| 測試案例 | 模板檔 | 產出檔 | 尺寸與格式 | 檔大小 | 頁數 | 總耗時（Node 24） | 驗證重點 |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **01 食譜卡 v1（雙欄書頁風）** | [`recipe-card.typ`](../templates/recipe-card.typ) | [`01-recipe-card.png`](../out/01-recipe-card.png) | `1072×1448` / 1ch | `87.2 KB` | 1 | `357–376 ms`（冷啟動含字型快取） | 雙欄排版、點線導引、中西混排 |
| **01b 食譜卡 v2（高對比廚房版）** | [`recipe-card-hc.typ`](../templates/recipe-card-hc.typ) | [`01b-recipe-kitchen-hc.png`](../out/01b-recipe-kitchen-hc.png) | `1072×1448` / 1ch | `71.4 KB` | 1 | `~132–148 ms` | **純黑高對比、大字單欄步驟、時間框標** |
| **02 書桌專注工作卡** | [`focus-card.typ`](../templates/focus-card.typ) | [`02-focus-card.png`](../out/02-focus-card.png) | `1072×1448` / 1ch | `55.0 KB` | 1 | `~91–96 ms` | 大字襯線日曆、四角裁切記號、勾選框 |
| **03 熱感紙採買清單** | [`market-receipt.typ`](../templates/market-receipt.typ) | [`03-market-receipt.png`](../out/03-market-receipt.png) | `1072×1448` / 1ch | `48.4 KB` | 1 | `~43–68 ms` | 等寬收據風格、分區清單、純向量條碼 |
| **04 超長溢位測試** | [`recipe-card.typ`](../templates/recipe-card.typ) | *(攔截不輸出)* | — | — | **2** | **`~4.8 ms`**（僅編譯） | 12 步驟長文精準觸發單頁溢位偵測 |
| **05a 藝廊海報（1-bit Atkinson）** | [`gallery-poster.typ`](../templates/gallery-poster.typ) | [`05a-gallery-atkinson.png`](../out/05a-gallery-atkinson.png) | `1072×1448` / 1ch | `120.7 KB` | 1 | **`130.7 ms`**（含裁切抖動 `61.6 ms`） | `sharp` `attention` 裁切、1-bit 網點純度 **100.0%**、`mapShadow()` 記憶體載入 |
| **05b 藝廊海報（16 階灰階對照）** | [`gallery-poster.typ`](../templates/gallery-poster.typ) | [`05b-gallery-grayscale16.png`](../out/05b-gallery-grayscale16.png) | `1072×1448` / 1ch | `202.9 KB` | 1 | **`147.8 ms`**（含裁切抖動 `71.8 ms`） | 16 階 Floyd-Steinberg 銀鹽質感、重用同虛擬路徑覆寫無快取殘留 |
| **06 季節插畫金句海報** | [`botanical-poster.typ`](../templates/botanical-poster.typ) | [`06-botanical-poster.png`](../out/06-botanical-poster.png) | `1072×1448` / 1ch | `47.5 KB` | 1 | **`66.9 ms`**（含裁切抖動 `22.2 ms`） | 白底茶花墨畫＋`whiteClip: 244` 無框純白融合、1-bit 純度 **100.0%** |
| **07 實機視覺校準卡** | [`eink-calibration.typ`](../templates/eink-calibration.typ) | [`07-eink-calibration.png`](../out/07-eink-calibration.png) | `1072×1448` / 1ch | `112.7 KB` | 1 | `237.1 ms`（冷啟動） | 4.5–9pt 中英字級尺、黑底反白滲墨、16 階灰階帶、0.25–1.5pt 線寬與四角安全區 |

> 註：`NodeCompiler.create()` 一次性初始化約 `88–200 ms`；之後單張文字或影像卡片熱編譯＋光柵化＋灰階輸出僅需 **`43–148 ms`**，足以支撐本地 Web UI 即時預覽（改用 PNG `compressionLevel: 6` 後，所有文字卡片亦進一步提速約 25–35%）。

---

## 5. 實測發現與關鍵踩坑紀錄

### 5.1 電子紙物理特性：對比度與字數決定「能不能用」
在比較 [`01-recipe-card.png`](../out/01-recipe-card.png)（v1）與 [`01b-recipe-kitchen-hc.png`](../out/01b-recipe-kitchen-hc.png)（v2）後，確認了兩條必須寫入正式版 **E-Ink-First Design System** 的鐵律：

1. **拒絕以淡灰階建立層級（純黑墨水優先）**
   - 電子紙雖具 300 PPI 高解析度，但反射式底色偏灰、先天對比度不足。v1 大量使用的 `luma(90)–luma(205)` 淡灰文字與虛線，在電腦螢幕顯得輕盈，但在實機上會變得模糊難讀。
   - v2 全面改為純黑（`#000000`），改以**黑底反白標籤、字級反差、字重、實線／虛線粗細與留白**拉開視覺層次，易讀性大幅提升。
2. **字數上限直接影響可用性（Sweet Spot 與減法哲學）**
   - 6 吋螢幕實體面積僅 `9.1 × 12.3 cm`，遠距離閱讀（如廚房流理台 40–50 cm）需要至少 `7.5–8.5pt` 的正文大小；雙欄排長文會迫使字體縮至 `5.5pt` 而難以實用。
   - v2 改為「上方雙欄精簡食材 ＋ 下方單欄大字步驟（附時間標籤 `7m + 2m`）」，字級放大近 40% 且一眼可掃讀。
   - **架構啟示**：
     - 持久化資料層可保存「完整詳細內容」，但卡片欄位應輸出精簡後的「看板速查版」。
     - 每種模板皆有物理最佳容量（如 6 吋食譜約 8–10 食材＋4–5 短步驟、專注卡 3–5 任務、採買單 10–14 項）。
     - 因採用真實物理 `pt`，切換至 7 吋（Libra）或 8 吋（Sage）時不會傻傻等比放大字體，而是自然釋放更多版面空間容納更多內容。

### 5.2 Typst 單頁排版實務眉角
- **頁尾與背景裝飾不可用正文末尾的 `#place(bottom, ...)`**：當正文接近底部邊界時，尾端的 `#place` 容易觸發多出一頁空白頁。正確寫法是一律放進 `#set page(footer: ..., background: ...)`，並預留足夠的 `margin.bottom` 與 `footer-descent` 避免頁尾裁切。
- **標題與副標間距**：大號中文明體標題（如 `17pt`）下緣較低，搭配斜體英文副標時需留足 `block(below: 5pt+)`，避免筆畫與英文上緣相碰。
- **溢位偵測可直接轉成 UX 優勢**：`doc.numOfPages > 1` 僅需約 `5 ms` 即可得知，未來可在 Web UI 即時提示「內容超出單頁（建議精簡或切換緊湊密度）」，把關每一張印出去的品質。

### 5.3 字型載入與開源跨平台策略
- Typst 原生支援 `.ttc` 字型集合（如 `Songti.ttc`、`Baskerville.ttc`、`Didot.ttc`），優於僅支援單一 `.ttf`/`.otf` 的引擎。
- 在 macOS 上，`PingFang.ttc` 實際藏於 `/System/Library/AssetsV2/com_apple_MobileAsset_Font*/.../AssetData`，預設系統字型掃描未必涵蓋，本次 PoC 透過動態掃描並傳入 `fontArgs: [{ fontPaths }]` 解決。
- **正式版建議**：開源發行不應依賴各作業系統不統一的系統字型，建議改採「**策展開源字型包**」（如源流明體／思源宋體＋思源黑體＋精選等寬／襯線英數字型），於首次啟動自動下載快取至 `~/.eink-board/fonts`，確保 macOS / Windows / Linux 產出 100% 像素一致。

### 5.4 `sharp` 灰階通道陷阱
- `@resvg/resvg-js` 輸出 4 通道 RGBA，單純呼叫 `sharp().grayscale()` 仍會保留 Alpha 通道（4ch，檔案較大）。
- 必須改用 `.flatten({ background: '#FFFFFF' }).toColourspace('b-w').png({ colourspace: 'b-w' })`，即可穩定輸出純 1 通道 8-bit 灰階 PNG（檔案縮減約 35–40%）。

### 5.5 Node.js 版本差異
- 在 Node 20 執行 `@myriaddreamin/typst-ts-node-compiler` 會印出無害的 `ExperimentalWarning: Importing JSON modules`。
- 切換至 **Node 24（`v24.24.0`）** 後警告完全消失，且所有原生模組皆免重編譯直接通過，正式版亦可順理成章採用 Node 24 內建的 `node:sqlite`。

### 5.6 影像抖動與 `mapShadow()` 實測發現與踩坑
1. **`mapShadow()` 路徑規則與即時覆寫**：
   - `compiler.mapShadow(join(ROOT, '__shadow/hero.png'), pngBuffer)` 搭配模板內的 `#image("/__shadow/hero.png")`（以 `/` 開頭對應 `workspace` 根目錄），可完全免去暫存檔。
   - 實測 `05a` → `unmapShadow()` → `05b` **重用相同虛擬路徑**時，Typst 立即讀取新影像（中央 1-bit 純度從 `100.0%` 立即切換為 `3.5%`），無殘留快取問題，並可避免常駐本機伺服器累積記憶體。
2. **1:1 物理像素對齊可保持 100.0% 1-bit 網點純度**：
   - 在 `sharp` 以精準像素尺寸（如 `920 × 840 px`）執行 `cover` 裁切與 Atkinson 抖動，並在 Typst 以 `width: (slot.widthPx / device.ppi) * 1in` 對應渲染後，經 `Typst -> plainSvg -> Resvg -> sharp` 整條管線的最終輸出仍保有 **100.00% 純黑白像素**，不會出現重採樣造成的灰霧或摩爾紋；同時為 1-bit 模板開啟 Resvg `imageRendering: 1`（nearest-neighbor）作為防護網。
3. **1-bit 高頻網點的 PNG 壓縮效能陷阱（實測差 8 倍！）**：
   - 1-bit 抖動圖像因高頻黑白網點熵值極高，若使用 `sharp().png({ compressionLevel: 9 })`，單次編碼即耗時 **`~465–469 ms`**（讓總耗時飆破 `1,045 ms`）。
   - 將 `mapShadow()` 用的記憶體中介 PNG 改為 `compressionLevel: 1`（耗時從 `469 ms` 降至 **`2.8 ms`**），最終輸出 PNG 改為 `compressionLevel: 6`（耗時從 `465 ms` 降至 **`18.3 ms`**，檔案僅增 `9 KB`），`05a` 端到端總耗時由 `1,045 ms` 驟降至 **`130.7 ms`**。
4. **白底插畫必備 `whiteClip`（亮部吸白）**：
   - 對水墨／植物插畫若直接套用標準誤差擴散，紙張背景些微灰噪會轉成零星黑點，導致無框插畫露出一圈矩形邊界。加入 `whiteClip: 244`（>=244 強制輸出 255 且不擴散殘餘誤差）後，茶花插畫 [`06-botanical-poster.png`](../out/06-botanical-poster.png) 完美無縫融入純白海報頁面。
5. **產品面取捨：同時提供「1-bit Atkinson 印刷點陣」與「16 階銀鹽灰階」**：
   - 對比 [`05a-gallery-atkinson.png`](../out/05a-gallery-atkinson.png)（`120.7 KB`）與 [`05b-gallery-grayscale16.png`](../out/05b-gallery-grayscale16.png)（`202.9 KB`）：Atkinson 呈現濃厚獨立出版／孔版印刷質感且檔小 40%、不受螢幕色階帶狀影響；16 階 Floyd-Steinberg 則可發揮 Kobo Carta 原生 16 灰階，忠實保留咖啡蒸氣等細膩過渡。正式版影像模板適合內建「點陣印刷 / 銀鹽灰階」風格切換。

### 5.7 Kobo Clara 2E USB 同步實測與 macOS FAT32 踩坑（[`src/kobo-sync.mjs`](../src/kobo-sync.mjs)）
以實機 **Kobo Clara 2E**（`/Volumes/KOBOeReader`，`MS-DOS FAT32`，韌體 `4.38.23852`）完成全流程驗證，實測發現以下四項關鍵工程細節：

1. **零設定自動機型識別與設定健康檢查**：
   - 解析 `.kobo/version` 第 6 欄 UUID 尾碼（`...00000386` → `Kobo Clara 2E`）即可自動對應解析度（`1072×1448`）、`300 PPI` 與螢幕尺寸，並以序號雜湊建立裝置識別鍵（`kobo-clara-2e-9ef86440`），完全免去使用者手動選機型。
   - 唯讀解析 `.kobo/Kobo/Kobo eReader.conf` 的 `[PowerOptions]`，可即時檢查 `ShowBookCover=true`、`FullscreenCoverInfoPanel=false`、`FullscreenCoverStretch=true` 是否符合滿版無黑框待機條件，且零侵入不改動原生設定檔。
2. **macOS FAT32 `._*.png` AppleDouble 必發陷阱（重大發現）**：
   - 實機首次掃描即發現先前經 Finder 複製留下的 5 個 `4096 B` `._*.png` 檔（含已被刪主檔的孤兒 `._01-recipe-card.png`）。因檔名仍以 `.png` 結尾，Kobo 隨機抽圖時極可能誤讀造成待機異常。
   - 更關鍵的是：**即使改用 Node.js 原生 `openSync + writeSync + fsyncSync` 純位元組寫入，macOS（`com.apple.provenance` 機制）仍會在 FAT32 上為每張新寫入的 `.png` 立即自動生成對應的 `._*.png`**（實測部署 7 張圖同步衍生 7 個 `._*.png`）。
   - **已驗證解法**：每次寫入完成並 `fsync` 後，必須立刻掃描清除 `.kobo/screensaver/` 內的 `._*` 與 `.DS_Store`；實測清除後檔案維持乾淨（無 `@` xattr 標記且不再再生），殘留垃圾檔穩定為 **0**。
3. **macOS `msdosfs` 連帶刪除導致 `ENOENT`**：
   - 在 FAT32 磁碟上刪除主圖檔時，系統驅動會自動連帶刪除成對的 `._*`；若程式照先前列舉清單逐一 `unlinkSync`，就會在刪除成對 `._*` 時拋出 `ENOENT`，但孤兒 `._*` 仍須顯式清除。解法為統一使用容忍 `ENOENT` 的 `safeUnlinkSync`。
4. **USB 同步生命週期實測數據（含 SHA-256 全檔回讀校驗）**：
   - **首次備份（冪等）**：自動備份 4 張原圖並過濾 5 個 `._*`，重複呼叫確認保留原始備份不覆寫。
   - **單卡乾淨部署**：`41.7 ms`（含清除、寫入、SHA-256 驗證與清 `._*`）。
   - **7 張實機驗證套組部署**：`178.4 ms`（全數 SHA-256 一致、自動清掉 7 個衍生 `._*.png`）。
   - **一鍵還原（4 張原圖）**：`126.8 ms`（SHA-256 全數還原一致、零 `._*` 殘留）。
   - **macOS 安全退片（`diskutil eject`）**：`672.0 ms`（驗證掛載點確實卸載 `unmounted=true`）。

### 5.8 Kobo Clara 2E 實機視覺校準結論（E-Ink-First Design System 定案參數）
於 Kobo Clara 2E（6 吋 `1072×1448 @ 300 PPI`）實際檢視 [`07-eink-calibration.png`](../out/07-eink-calibration.png) 與 6 張文字／影像樣張後，確立正式版所有模板必須遵守的物理設計規範：

| 規範項目 | 實機校準結論（定案 Token） | 設計應用準則 |
| :--- | :--- | :--- |
| **近距閱讀字級下限（~30 cm）** | **`6.0 pt`** | 書桌專注卡、採買便條、輔助註解等正文不得低於 `6.0 pt`（舊版 `02-focus-card`、`03-market-receipt` 的 `4.5–5.7 pt` 需於正式版上調） |
| **中遠距速查字級（~50 cm）** | **最低 `7.0 pt`，舒適 `7.5 pt+`** | 廚房食譜步驟、遠看標題／關鍵數字採 `7.5 pt` 以上，確保流理台距離一目了然 |
| **文字灰階對比下限** | **最淡極限 `luma(120)`（禁用 `>= L160`）** | 主要內文一律純黑 `luma(0)`；次要資訊控制在 `L0–L90`；`L120` 僅供已完成刪除線或極次要標籤，全面禁用 `L160+` 文字 |
| **線條階層規範** | **細微分隔 `0.35pt + L175`；區塊主分隔 `#000` 實線／虛線** | 密集清單列間可用 `0.35pt + L175` 柔和分隔（不搶字）；大區塊與頁首頁尾結構線必須用純黑 `0.6–1.2pt` 或純黑虛線 |
| **影像風格（1-bit vs 16 階）** | **兩者皆保留為可選項目（不二選一）** | 16 階初看細膩討喜；1-bit Atkinson 久看與遠觀更具立體感與獨立出版文青氣質。影像模板提供「點陣印刷 / 銀鹽灰階」即時切換 |
| **螢幕幾何與安全邊距** | **`4pt` 外框與 `8pt` 準星 100% 精準無裁切無拉伸** | `(px / ppi) * 1in` 滿版對齊驗證成功；正式版建議保留 `>= 10–14pt` 內容頁邊距維持紙卡留白質感 |

---

## 6. 待驗證項目與下一步

1. ~~**影像類模板驗證（照片／插畫＋點陣抖動）**~~ ✅ **已完成（2026-12-22）**：已透過 [`src/image-dither.mjs`](../src/image-dither.mjs)、[`templates/gallery-poster.typ`](../templates/gallery-poster.typ) 與 [`templates/botanical-poster.typ`](../templates/botanical-poster.typ) 驗證 `sharp` `cover` 裁切、1-bit Atkinson 與 16 階灰階抖動、`compiler.mapShadow()` 記憶體傳圖與 100% 網點純度，熱渲染總耗時 `67–148 ms`。
2. ~~**Kobo 實機視覺與 USB 同步驗證**~~ ✅ **已完成（2026-12-23）**：
   - 透過 [`src/kobo-sync.mjs`](../src/kobo-sync.mjs) 完成 macOS 自動偵測、`.kobo/version` 機型識別、`[PowerOptions]` 健檢、冪等備份、純淨部署（自動清 `._*` ＋ SHA-256 驗證）、一鍵還原與 `diskutil eject` 安全退片。
   - 透過 [`07-eink-calibration.png`](../out/07-eink-calibration.png) 與 6 張樣張完成 6 吋實機肉眼校準，定案字級下限（`6pt` / `7.5pt`）、灰階文字極限（`<= L120`）、兩級線條規範、影像雙風格可選與 1:1 滿版邊界精度。
3. **正式 MVP 架構設計（下一階段）**：基於已驗證的渲染管線、USB 同步模組與實機 Design System 規範，定案資料模型（持久化卡片庫 vs 隨手 Memo）、模板插件結構、策展開源字型包管理與本地 Web UI 互動流程。
