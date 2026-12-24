// E-Ink-First Design System — 實機校準共用 Token（Kobo Clara 2E 300 PPI 實測定案）
// 1. 字級下限：30cm 桌邊閱讀 >= 6.0pt；50cm 廚房速查 >= 7.5pt
// 2. 灰階文字上限：最淡 luma(120)，全面禁用 >= luma(160) 文字
// 3. 線條兩級階層：密集清單列間 0.35pt + luma(175)；區塊結構主線純黑實線／虛線
// 4. 字型策略：策展開源字型包優先，離線自動 fallback 各平台系統字型

#let ink-black = luma(0)
#let ink-strong = luma(40)
#let ink-secondary = luma(80)
#let ink-muted = luma(120)

#let stroke-item = 0.35pt + luma(175)
#let stroke-section = 0.75pt + black
#let stroke-heavy = 1.25pt + black
#let stroke-dash = (paint: black, thickness: 0.45pt, dash: (2pt, 2pt))

#let serif-fonts = ("Noto Serif CJK TC", "Noto Serif TC", "Songti TC", "STSong", "PMingLiU", "Microsoft JhengHei", "EB Garamond", "Baskerville", "Georgia")
#let latin-serif = ("EB Garamond", "Baskerville", "Georgia", "Noto Serif CJK TC", "Noto Serif TC", "Songti TC", "PMingLiU")
#let sans-fonts = ("Noto Sans CJK TC", "Noto Sans TC", "PingFang TC", "Hiragino Sans GB", "Microsoft JhengHei", "STHeiti", "Avenir Next")
#let mono-fonts = ("IBM Plex Mono", "Menlo", "Consolas", "Courier New", "Noto Sans CJK TC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei")
#let handwriting-fonts = ("ChenYuluoyan 2.0", "ChenYuluoyan 2.0 Thin", "辰宇落雁體 2.0", "辰宇落雁體 2.0 Thin", "Noto Serif CJK TC", "Noto Serif TC", "Kaiti TC", "STKaiti", "DFKai-SB", "Songti TC")

// 辰宇落雁體 2.0（Thin 單字重）Kobo Clara 2E 300 PPI 實機校準：0.15pt 圓頭微描邊最自然，無尖刺破圖
#let handwriting-stroke(paint, scale: 1.0) = (
  paint: paint,
  thickness: 0.15pt * scale,
  join: "round",
  cap: "round",
)

#let px-to-in(px, ppi) = (px / ppi) * 1in

// 以 Kobo Clara 2E (6", 1072px @ 300 PPI = 3.573in) 為 1.0 基準的螢幕物理寬度縮放比
// Libra 7" ≈ 1.18, Sage 8" ≈ 1.34, Elipsa 10.3" ≈ 1.73
#let layout-scale(device) = calc.max(0.85, (device.width / device.ppi) / (1072 / 300))

// 溫和字級縮放：6" 維持實機精校基準，大螢幕（Sage / Elipsa）適度放大字級並保留充裕留白
#let type-scale(device) = 1 + (layout-scale(device) - 1) * 0.45
