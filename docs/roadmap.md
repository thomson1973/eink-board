# eink-board 產品路線圖（Roadmap）

本文件記錄 `eink-board` 自 `v0.1.0` 公開發行後的中長期演進規劃、架構評估結論與資料庫向後相容原則。

為方便採「單一工作階段處理單一任務（one-session-per-task）」的開發節奏，每個里程碑均切分為邊界明確的子任務（`M2-1`、`M2-2`…），各自附有技術邊界、相容性守則與驗收條件（Definition of Done）。

---

## 核心設計原則

### 1. 資料庫向後相容憲法（Public Release Guardrails）
`eink-board` 已於 npm 公開發行，任何功能擴充皆必須遵守以下原則，**確保舊版建立的資料絕不遺失或損壞**：

- **版本化遷移（`PRAGMA user_version`）**：所有 schema 變更統一透過遞增版本號的冪等遷移腳本在 transaction 內執行。
- **升級前自動備份**：當偵測到 `currentVersion < targetVersion` 時，必須先執行 `PRAGMA wal_checkpoint(TRUNCATE)`，將現有 `data.db` 自動備份至 `~/.eink-board/backups/db/data-v{old}-{timestamp}.db` 後再遷移。
- **純加法演進（Additive-only）**：優先新增資料表、可選欄位（附預設值）或 JSON 內部欄位；避免破壞性 `DROP` / 改欄位語意。
- **JSON Schema 版本化與寬鬆讀取**：複合型模板資料（如自由版型）於 `data_json` 內標註 `schemaVersion`；Zod 驗證對缺漏欄位補預設值、對未知區塊安全降級，不因版本差異崩潰。
- **路徑可攜性**：不假設本機絕對路徑跨機有效（例如 `assets.storage_path` 需支援相對於 `assetsDir` 的 fallback 解析）。
- **回歸測試保護**：維護一份凍結的 `v0.1.0` SQLite schema + 測試資料 fixture，每次 `npm test` 皆驗證新版可無損開啟、讀取與渲染舊版資料庫。

### 2. 延續零外部 CLI 依賴與活版質感底線
- 持續以內嵌 Typst（`@myriaddreamin/typst-ts-node-compiler`）＋ Resvg ＋ Sharp 作為唯一排版與輸出核心，不引入 Headless Browser 或外部 CLI。
- 自由版型採「**策展式自由（Constrained Freedom）**」：沿用 300 PPI 實機校準的 E-Ink 設計系統（字級下限 `6.0pt`、灰階最淡 `luma(120)`、策展開源字型族），確保使用者自由組合時依然維持清晰可讀的活版印刷質感。

### 3. 資料自主權（Zero Lock-in）
- 使用者在 `eink-board` 累積的食譜、卡片、圖片與閱讀書摘必須能隨時**完整帶走**：
  - **系統可讀（Machine-readable）**：可無損再匯入的跨版本封存檔。
  - **人可讀（Human-readable）**：脫離系統也能閱讀、歸檔或分享的 Markdown / HTML / PDF。

---

## 版本總覽與發行節奏

| 版本 | 主題定位 | 狀態 | 核心交付 |
| :--- | :--- | :---: | :--- |
| **`v0.1.0`** | 公開初版（MVP） | 已發行 | 6 款活版模板、Kobo 書摘庫、USB 零侵入同步、開源字型包 |
| **`v0.2.0`** | 日常體驗、設定中心與資料可攜 | 已發行 | 卡片庫手風琴／釘選、統一日期選擇器、DB 遷移地基、設定中心、雙層次匯出／匯入 |
| **`v0.3.0`** | 自由版型 Phase 1（積木 MVP） | 已發行 | 編輯器模組化拆檔、積木堆疊引擎（文字／分隔線／留白／清單／日期時間、框線、對齊、頁首頁尾） |
| **`v0.4.0`** | 自由版型 Phase 2（影像與進階積木） | 開發完成（待發行） | `RenderEngine` 多圖槽與抖動快取、`card_assets` 追蹤、圖片／引文框／KV 列／條碼／QR Code 積木 |
| **`v0.5.0`** | 跨裝置同步（同步資料夾 Tier 2） | 規劃中 | `tombstones` 刪除紀錄、Per-entity JSON 雙向同步（相容 iCloud / Google Drive 桌面版 / Dropbox / Git） |
| **Backlog** | 遠期評估項目 | 暫緩／視需求 | 自由版型 Preset、模板轉換、Google Drive OAuth 直連（Tier 3） |

---

## `v0.2.0` — 基礎建設、設定中心與雙層次匯出／匯入

> **目前已完成項目**：
> - 統一卡片庫手風琴分組、常用釘選、瀏覽器 UI 狀態保留與刪除確認對話框（`9fe71a4`）
> - 統一日期／時間選擇器與日期卡片快捷填入（`1af60dc`）
> - `M2-1` 資料庫版本化遷移地基（`user_version = 1`）、升級前自動備份與資產路徑可攜性
> - `M2-2` 設定中心（Settings）基礎架構（`SettingsRepo`、`/api/settings` & `/api/settings/storage`、`SettingsModal` 四分頁）
> - `M2-3` 系統可讀「資料型匯出／匯入」（Portable Archive `.zip`、`/api/transfer/*`、`eink-board export/import` CLI、設定中心差異預覽匯入流程）
> - `M2-4` 人可讀「閱讀與分享型匯出」（`RenderEngine.renderPdf()`、`server/transfer/human-export.ts`、單卡 PNG/PDF/Markdown/HTML 匯出選單與整庫 Markdown `.zip` / 離線 HTML 匯出）

### `M2-1`：資料庫版本化遷移地基與資產路徑可攜性（已完成）
- **狀態**：已完成（`PRAGMA user_version = 1`、升級前 `wal_checkpoint(TRUNCATE)` 自動備份與保留上限、`AssetsRepo` 跨機路徑 fallback、`test/db-migration.test.ts` 凍結 `v0.1.0` 回歸測試全數通過）。
- **目標**：在加入新功能前，先建立正式的 SQLite 版本遷移、自動備份與跨機路徑相容機制。
- **工作範圍**：
  - 於 `server/db/database.ts` 引入 `PRAGMA user_version`（將現有 `v0.1.0` + `pinned` / `source_note_id` 結構收斂為 `version = 1`）。
  - 實作升級前自動 `wal_checkpoint(TRUNCATE)` 並備份至 `~/.eink-board/backups/db/`（可保留最近 N 份防膨脹）。
  - 修正 `server/db/assets.repo.ts`：`getStoragePath()` 若原 `storage_path` 不存在，自動 fallback 解析 `join(this.assetsDir, basename(row.storage_path))`；確保整包搬移 `~/.eink-board` 跨電腦仍可正常載入圖片。
  - 新增 `test/db-migration.test.ts`：以凍結的 `v0.1.0` DDL 與範例資料建立舊庫，驗證升級後資料完整性與備份檔產生。
- **驗收條件**：`npm run typecheck && npm test` 全數通過；舊版 `v0.1.0` DB 無損升級且自動留下備份。

### `M2-2`：設定中心（Settings）基礎架構（已完成）
- **狀態**：已完成（`SettingsRepo` 持久化至 SQLite `settings` 表、`GET/PATCH /api/settings`、`GET /api/settings/storage`、`POST /api/settings/backups`、`TopBar` 設定按鈕與 `SettingsModal` 四大分類面板、`test/settings.test.ts` 與 `test/settings-ui.test.ts` 全數通過）。
- **目標**：啟用資料庫中已預留的 `settings` 資料表，提供本機資料路徑檢視、系統偏好與未來同步設定的統一入口。
- **工作範圍**：
  - 後端：新增 `server/db/settings.repo.ts` 與 `server/routes/settings.ts`（`GET /api/settings`、`PATCH /api/settings`、`GET /api/settings/storage` 回傳 `homeDir`、`dbPath`、`assetsDir`、`fontsDir`、`backupsDir` 與各目錄容量／檔案數）。
  - 前端：於 `TopBar` 新增設定按鈕與設定面板（Modal 或 Drawer），先涵蓋：
    1. **資料與儲存空間**：顯示目前資料目錄（支援 `EINK_BOARD_HOME` 環境變數說明）、各子目錄容量與 DB 自動備份列表。
    2. **資料匯出／匯入入口**（銜接 `M2-3`、`M2-4`）。
    3. **預留分頁／區塊架構**：供 `v0.5.0` 直接掛載「同步資料夾路徑、同步頻率與衝突策略」。
  - 設計原則：不讓未經保護的路徑切換造成使用者「找不到原資料」；若未來提供自訂資料路徑，需透過啟動設定或明確搬移引導處理。
- **驗收條件**：設定讀寫持久化至 SQLite `settings` 表，API 與 UI 皆有基本測試覆蓋。

### `M2-3`：系統可讀「資料型匯出／匯入」（Portable Archive）（已完成）
- **狀態**：已完成（`fflate` `.zip` 封存核心 `server/transfer/portable-archive.ts`、`GET /api/transfer/export-archive`、`POST /api/transfer/import-archive/preview` & `POST /api/transfer/import-archive`、CLI `eink-board export/import`、設定中心一鍵匯出與差異預覽／衝突策略／還原確認流程、`test/portable-archive.test.ts` 與 `test/settings-ui.test.ts` 全數通過）。
- **目標**：建立完整、跨版本相容、可無損再匯入的封存備份機制，解除使用者的資料鎖定焦慮。
- **封存格式設計**（`.einkboard.zip`，採用輕量 MIT ZIP 套件如 `fflate`）：
  ```text
  eink-board-backup-YYYYMMDD-HHmmss.zip
  ├── manifest.json        # { formatVersion: 1, appVersion, exportedAt, counts, schemaVersion }
  ├── cards.json           # 所有卡片（含 tags, data, notesMarkdown, pinned, inDeck, deckOrder, sourceNoteId, assetId）
  ├── reading-notes.json   # 所有書摘（含 source, sourceId, tags, starred, annotation）
  ├── settings.json        # 可攜偏好設定（排除本機硬體路徑與裝置序號）
  └── assets/
      └── <sha256-id>.<ext>  # 原圖資產（以內容雜湊命名，天然去重）
  ```
- **工作範圍**：
  - 後端：新增匯出／匯入服務與 API：
    - `GET /api/transfer/export-archive`：串流或回傳完整 `.zip`。
    - `POST /api/transfer/import-archive/preview`：Dry-run 解析封存檔，回傳將新增／更新／略過／衝突的卡片、書摘與資產統計。
    - `POST /api/transfer/import-archive`：支援 **合併模式（預設，安全不刪既有資料）** 與 **完整還原模式**；寫入順序嚴格依外鍵 `assets → reading_notes → cards`，寫入前強制觸發一次 DB 自動備份。
  - 去重與衝突規則：
    - `assets`：以 SHA-256 `id` 冪等去重。
    - `reading_notes`：以 `source_id`（Kobo BookmarkID）或 `id` 去重。
    - `cards`：以 `id` 比對，衝突時可選「保留較新」、「略過」或「另存為新副本」。
  - CLI 擴充（`bin/eink-board.mjs`）：新增 `eink-board export <path.zip>` 與 `eink-board import <path.zip> [--mode=merge|replace]`。
  - 前端：於設定中心提供「一鍵匯出完整備份」與「上傳封存檔 → 差異預覽 → 確認匯入」流程。
- **驗收條件**：完整匯出 → 清空或新建空庫匯入 → 卡片、圖片、書摘、書摘關聯與輪播順序 100% 還原；重複合併匯入保持冪等不產生重複資料。

### `M2-4`：人可讀「閱讀與分享型匯出」（Markdown / HTML / PDF）（已完成）
- **狀態**：已完成（`RenderEngine.renderPdf()` 零依賴向量 PDF、`server/transfer/human-export.ts` 全 6 款模板 Markdown / 離線 HTML 轉換器與整庫 Markdown `.zip` 合集、`/api/transfer` 單卡與整庫匯出端點、`EinkPreview` 四格式匯出下拉選單、`SettingsModal` 整庫匯出控制、`test/human-export.test.ts` 與 `test/settings-ui.test.ts` 全數通過）。
- **目標**：提供「給人看」的匯出能力，讓使用者可隨時脫離系統移轉至 Obsidian / Notion，或直接分享食譜、海報與書摘給未安裝 `eink-board` 的對象。
- **三種格式與定位**：
  1. **Markdown（`.md` 或 `.zip` 含 `assets/` 原圖）**：
     - 單卡匯出為結構化 Markdown（將食譜食材／步驟、工作卡任務勾選、採買分區清單、海報資訊、書摘與底下的 `notesMarkdown` 完整轉譯，附 YAML frontmatter）。
     - 整庫匯出為依模板類別分資料夾的 Markdown 壓縮包（含相對路徑圖片與書摘庫 Markdown），直接解壓即可放入 Obsidian Vault 或匯入 Notion。
  2. **HTML（單一離線 `.html`）**：
     - 內嵌簡潔的活版印刷風格 CSS，單卡或整庫卡片合集皆可直接用瀏覽器開啟閱讀、分享或列印，不依賴外部 CDN。
  3. **PDF（零依賴向量 `.pdf`）**：
     - 直接利用現有 `@myriaddreamin/typst-ts-node-compiler` 原生支援的 `compiler.pdf(doc)` 輸出單卡向量 PDF（保留原汁原味的活版排版與字型，零新增外部套件）。
- **工作範圍**：
  - 後端：
    - 於 `RenderEngine` 新增 `renderPdf()` 方法（重用既有 Typst 編譯與圖片前置管線）。
    - 新增 `server/transfer/human-export.ts`（各模板的 Markdown / HTML 轉換器）與對應路由（單卡與整庫匯出）。
  - 前端：
    - 卡片預覽／編輯列提供「匯出（PNG / PDF / Markdown / HTML）」下拉選單。
    - 設定中心提供「整庫人可讀匯出（Markdown 合集 / 離線 HTML）」。
- **驗收條件**：所有 6 款既有模板皆可正確輸出 Markdown、HTML 與 PDF；PDF 檔案 header 與頁數驗證通過測試。

---

## `v0.3.0` — 自由版型 Phase 1（積木堆疊 MVP）

### `M3-1`：前端 `CardEditor` 模組化拆檔（純重構前置）（已完成）
- **狀態**：已完成（`CardEditor.tsx` 精簡至 188 行，6 款模板表單拆至 `web/src/components/editors/` 並以 `TEMPLATE_EDITOR_MAP` 統一註冊，抽出共用 `AssetPickerPanel.tsx` 含上傳／資產快選／抖動控制／引用刪除確認與自訂擴充槽，`test/card-editor-ui.test.ts` 與既有的 11 個測試套件全數通過）。
- **目標**：`web/src/components/CardEditor.tsx` 目前已逾 1,560 行，加入自由版型前先拆解為可維護的模組結構。
- **工作範圍**：
  - 將各模板表單拆至 `web/src/components/editors/`（如 `RecipeEditor.tsx`、`FocusEditor.tsx`、`MarketReceiptEditor.tsx`、`GalleryPosterEditor.tsx`、`BotanicalPosterEditor.tsx`、`ReadingExcerptEditor.tsx`）。
  - 抽出共用的影像上傳／資產快選／刪除確認面板（`AssetPickerPanel.tsx`），供現有影像模板與未來自由版型圖片積木共用。
- **驗收條件**：純重構、零功能回歸，`npm run typecheck && npm run build && npm test` 通過。

### `M3-2`：自由版型核心引擎、Typst 積木渲染與編輯器（Phase 1）（已完成）
- **狀態**：已完成（新增 `shared/freeform.ts` 型別輔助／日期格式化／3 組起始範本、統一 `TEMPLATE_IDS`、註冊 `freeform` 模板與寬鬆降級 `freeformCardSchema`、實作 `server/templates/typst/freeform.typ`、補齊 Markdown/HTML/PDF 人可讀匯出、新增 `FreeformEditor.tsx` 並接線至 `TEMPLATE_EDITOR_MAP`/`Sidebar`/`TemplatePicker`，`test/freeform.test.ts` 與既有的 12 個測試套件共 81 項測試全數通過）。
- **目標**：新增 `freeform` 模板，讓使用者透過垂直堆疊積木自由組版，同時保留單頁溢位警示與 300 PPI 閱讀品質護欄。
- **資料模型設計**（存入 `cards.data_json`，無需改動 SQLite DDL）：
  ```ts
  interface FreeformCardData {
    schemaVersion: 1;
    page: {
      frame: 'none' | 'thin' | 'double' | 'corners' | 'notched';
      margin: 'compact' | 'normal' | 'generous';
      verticalAlign: 'top' | 'middle' | 'bottom';
      header: { enabled: boolean; left: string; center: string; right: string; divider: boolean };
      footer: { enabled: boolean; left: string; center: string; right: string; divider: boolean };
    };
    blocks: Array<
      | { id: string; type: 'text'; content: string; font: 'serif' | 'sans' | 'mono' | 'latin-serif'; weight: 'regular' | 'medium' | 'bold'; size: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl'; tone: 'black' | 'strong' | 'secondary' | 'muted'; align: 'left' | 'center' | 'right' }
      | { id: string; type: 'divider'; style: 'solid' | 'dashed' | 'double' | 'ornament'; widthPct: 30 | 60 | 100; align: 'left' | 'center' | 'right' }
      | { id: string; type: 'spacer'; mode: 'fixed' | 'flex'; heightPt: number }
      | { id: string; type: 'list'; style: 'bullet' | 'number' | 'checkbox'; font: 'serif' | 'sans' | 'mono'; size: 'sm' | 'md' | 'lg'; align: 'left' | 'center' | 'right'; items: Array<{ text: string; checked?: boolean }> }
      | { id: string; type: 'datetime'; isoDate: string; display: 'calendar-hero' | 'inline-date' | 'date-weekday' | 'datetime'; align: 'left' | 'center' | 'right' }
    >;
  }
  ```
- **工作範圍**：
  - 後端與 Typst：
    - 註冊 `freeform` 模板於 `server/templates/registry.ts` 與 `shared/types.ts`（含對應 Zod schema 預設值與未知 block 安全降級）。
    - 實作 `server/templates/typst/freeform.typ`：固定頁首／頁尾槽、中間主內容區以 `#v(1fr)` 實現 `top / middle / bottom` 垂直對齊、依 `blocks` 迴圈渲染各積木，套用 `design-tokens.typ` 的 `layout-scale` / `type-scale`。
    - 更新 `M2-4` 人可讀匯出器，讓 `freeform` 卡片也能正確匯出 Markdown / HTML / PDF。
  - 前端：
    - 新增 `FreeformEditor.tsx`：頁面設定折疊區（框線、邊距、垂直對齊、頁首／頁尾）＋ 積木清單（直接重用 `SortableList` 拖曳與鍵盤排序）＋ 單一積木展開編輯 ＋ 底部「＋ 新增積木」選單。
    - 內建 2–3 組自由版型起始範本（例如：空白畫布、極簡座右銘、極簡每日清單），降低初次開啟的空白焦慮。
- **驗收條件**：多螢幕尺寸（Clara 6" / Libra 7" / Sage 8" / Elipsa 10.3"）自動化渲染與溢位偵測測試通過；舊有 6 款模板零受影響。

---

## `v0.4.0` — 自由版型 Phase 2（影像積木與進階元件）

### `M4-1`：多圖渲染管線、抖動快取與 `card_assets` 關聯追蹤（已完成）
- **狀態**：已完成（SQLite `user_version = 2` 新增 `card_assets` 關聯表與自動回填遷移、`shared/card-assets.ts` 前後端共用資產引用解析、`CardsRepo` 自動同步與 `AssetsRepo.getReferencingCards()/delete()` 雙來源追蹤、`RenderEngine` 泛化為多圖槽 `computeImageSlots?()` 搭配單圖 dithering LRU 快取、`freeform` 多圖槽與 Typst「圖片已移除」極簡虛線降級佔位框、`/api/assets/:id/references` 與前端 `AssetPickerPanel` 多圖引用警示、`test/multi-image-pipeline.test.ts` 與既有的 14 個測試套件共 95 項測試全數通過）。
- **目標**：解除現有 `RenderEngine` 與資料庫「一卡僅限一圖」的架構限制，並優化含圖卡片的即時預覽效能。
- **工作範圍**：
  - DB 遷移（`user_version` 遞增）：新增純加法關聯表 `card_assets(card_id TEXT REFERENCES cards(id) ON DELETE CASCADE, asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE, PRIMARY KEY (card_id, asset_id))`；於 `CardsRepo.create/update` 自動同步卡片所引用的 `assetId` 清單，`AssetsRepo.getReferencingCards()` 與 `delete()` 同步涵蓋 `cards.asset_id` 與 `card_assets`。
  - 渲染引擎（`server/render/engine.ts`）：
    - 將 `computeImageSlot` 泛化為支援多圖槽 `computeImageSlots?()`（向下相容既有單槽模板），統一管理多個 `mapShadow` / `unmapShadow`。
    - 加入 **單張圖片 dithering LRU 快取**（key 為 `assetId + width + height + mode + crop + contrast + whiteClip`），編輯文字時不重算圖片抖動。
    - 若某張圖片積木引用的資產已遭刪除，Typst 優雅顯示「圖片已移除」極簡虛線佔位框，不中斷整張卡片渲染。
- **驗收條件**：多圖同時渲染、資產刪除引用警示與快取命中皆有自動化測試驗證；舊版 DB 無損升級。

### `M4-2`：圖片積木與進階排版元件（已完成）
- **狀態**：已完成（新增零外部依賴 ISO/IEC 18004 像素對齊向量 QR Code 引擎 `shared/qrcode.ts`、擴充 `freeform` 10 類積木型別與寬鬆 Zod schema、`computeFreeformContentWidthPt()` 共用內容寬度計算、`brew-spec` 起始範本、`barcode.typ` 對齊擴充與 `freeform.typ` 實作 `callout`／`kv`／`barcode`／`qrcode` 渲染、`FreeformEditor.tsx` 整合 `AssetPickerPanel` 圖片積木與 4 款進階積木表單＋`onUploadAsset` 獨立上傳通道、`server/transfer/human-export.ts` 多圖相對路徑 Markdown `.zip` 與離線 HTML base64／內嵌向量 SVG 匯出、`test/qrcode.test.ts` 與 `test/freeform-advanced.test.ts` 連同既有 15 個測試套件共 101 項測試全數通過）。
- **目標**：讓自由版型支援圖文混排與更多活版實用元件。
- **工作範圍**：
  - **`image` 積木**：重用 `AssetPickerPanel` 挑選／上傳圖片；可選寬度比例（`40% / 60% / 80% / 100%`）、長寬比（`1:1 / 4:3 / 16:9 / 3:4`）、水平對齊、Atkinson 1-bit / 16 階灰階、裁切焦點、對比度與白底吸白開關。
  - **進階積木**：
    - `callout`（左直線引文／備忘提示框，可選標籤與對齊）
    - `kv`（左右對齊鍵值列，適合課表、菜單、沖煮參數表）
    - `barcode`（重用已抽離的 `shared/barcode.ts` 與 `server/templates/typst/barcode.typ` 實掃向量條碼引擎，支援裝飾／手機載具／通用 Code 128／隱藏，並於此階段評估加入 QR Code 積木）
  - 同步更新 `freeform` 的 Markdown / HTML 匯出支援（含圖片相對路徑）。
- **驗收條件**：含多張圖片＋進階元件的自由版型在 4 種 Kobo 尺寸下通過渲染測試且預覽流暢。

---

## `v0.5.0` — 跨裝置同步（Tier 2：無授權門檻的同步資料夾）

> **架構關鍵**：絕不直接讓 iCloud / Google Drive / Dropbox 同步 SQLite WAL 檔案（`data.db` / `-wal` / `-shm`），否則多機開啟極易造成資料庫損毀。正確做法是 **本機保留 SQLite 作為工作資料庫，同步資料夾內存放 Per-entity JSON 與不可變原圖**。

### `M5-1`：同步地基（`tombstones` 表與設定中心同步介面）
- **目標**：補齊跨裝置雙向同步所需的刪除追蹤與設定項目。
- **工作範圍**：
  - DB 遷移（`user_version` 遞增）：新增獨立表 `tombstones(entity_type TEXT, entity_id TEXT, deleted_at TEXT, PRIMARY KEY (entity_type, entity_id))`；於卡片與書摘刪除時寫入 tombstone（完全不改動既有資料表查詢語句）。
  - 設定中心擴充「同步設定」區塊：
    - 同步資料夾路徑（支援 iCloud Drive / Google Drive 桌面版 / Dropbox / OneDrive / Syncthing / 本機 Git Repo 目錄）
    - 同步頻率（手動 / 啟動時自動 / 定時背景同步如每 5 分鐘）
    - 衝突策略（預設「自動保留衝突副本」，絕不靜默丟失資料）
    - 上次同步時間、狀態摘要與「立即同步」按鈕

### `M5-2`：Per-entity JSON 雙向同步引擎
- **目標**：安全、冪等且人類可檢視的跨電腦同步機制。
- **同步目錄結構**：
  ```text
  <SyncFolder>/
  ├── sync-manifest.json     # { syncFormatVersion: 1, lastSyncedBy, updatedAt }
  ├── cards/<id>.json        # 單張卡片獨立 JSON（不同電腦改不同卡完全零衝突）
  ├── notes/<id>.json        # 單則書摘獨立 JSON
  ├── tombstones.json        # 刪除紀錄合併表
  └── assets/<sha256>.<ext>  # 不可變原圖檔（天然冪等、永不衝突）
  ```
- **工作範圍**：
  - 實作雙向 Diff & Merge 演算法（以 `updatedAt` 與內容雜湊比對；雙邊同時修改同一張卡時，保留較新版並將另一版本另存為「`<標題>（同步衝突副本）`」）。
  - 隔離本機硬體紀錄：`deployments` 與 Kobo 原始待機圖 `backups/` 維持僅存於本機 `~/.eink-board/`，不寫入同步資料夾。
  - 新增 CLI：`eink-board sync`（可搭配系統排程或 Git hook）。
- **驗收條件**：以模擬雙機（兩個獨立 `homeDir` 共用同一同步目錄）撰寫自動化測試，完整覆蓋新增、修改、刪除傳播（tombstone）、資產同步與雙邊同時編輯衝突副本保留。

---

## Backlog（遠期評估項目，暫不排入近期開發）

以下項目經評估屬錦上添花或維運門檻較高，先記錄備忘，待社群回饋與實際使用量明朗後再決定是否啟動：

1. **自由版型 Phase 3（進階工作流）**：
   - 將編輯好的自由版型另存為個人自訂範本（User Preset）。
   - 將既有 6 款固定模板「一鍵轉為自由版型」繼續微調。
2. **跨裝置同步 Tier 3 — Google Drive OAuth API 直連（目前暫緩）**：
   - **暫緩原因**：
     - 即使採用最小權限 `drive.file` / `drive.appdata`（免付費 CASA 稽核），對超過 100 名公開使用者仍須通過 Google OAuth Brand Verification（需專屬網域、隱私權政策／服務條款頁、審查 Demo 影片與持續維護）。
     - 未通過審查的 Testing 模式僅限 100 名白名單測試者，且 Refresh Token **7 天過期**，不適合公開開源工具。
     - 公開 npm 套件若內嵌作者的 OAuth Client ID，配額與濫用風險皆由作者的 GCP 專案承擔；若改採 BYO Credentials（讓使用者自建 GCP OAuth），對一般閱讀器用戶門檻過高。
   - **重啟條件**：未來若專案衍生出配套 Web 服務，或有強烈社群需求願接受 BYO OAuth 進階模式，再行評估啟動。
