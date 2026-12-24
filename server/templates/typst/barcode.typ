// 通用純向量條碼元件（供 market-receipt 與未來 M4-2 freeform barcode 積木共用）
// 實掃模式由 shared/barcode.ts 預先完成像素對齊與編碼，確保每條黑線落在整數實體像素邊界。

#let decorative-bars = (2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 1, 2, 1, 3, 1, 2, 2, 1)

#let render-barcode(
  spec,
  alignment: center,
  mono-fonts: ("JetBrains Mono", "Noto Sans TC"),
  sans-fonts: ("Noto Sans TC", "PingFang TC"),
  ink-black: rgb("#000000"),
  ink-secondary: rgb("#555555"),
  ink-muted: rgb("#888888"),
  bar-ink: rgb("#000000"),
) = {
  if spec.mode == "none" {
    none
  } else if spec.mode == "decorative" {
    align(alignment)[
      #block(above: 0pt, below: 0pt)[
        #stack(
          dir: ltr,
          spacing: 1.2pt,
          ..decorative-bars.map(w => rect(width: w * 0.95pt, height: spec.heightPt * 1pt, fill: ink-black, stroke: none))
        )
      ]
      #if spec.displayText != "" [
        #block(above: 2.5pt, below: 0pt)[
          #text(font: mono-fonts, size: 6pt, tracking: 0.14em, fill: ink-secondary)[#spec.displayText]
        ]
      ]
    ]
  } else if spec.mode == "scannable" {
    align(alignment)[
      #block(above: 0pt, below: 0pt)[
        #box(
          fill: white,
          inset: (
            left: spec.quietLeftPt * 1pt,
            right: spec.quietRightPt * 1pt,
            top: 2pt,
            bottom: 2pt,
          ),
        )[
          #box(
            width: spec.barsWidthPt * 1pt,
            height: spec.heightPt * 1pt,
          )[
            #for bar in spec.bars [
              #place(
                top + left,
                dx: bar.x * spec.unitPt * 1pt,
                rect(
                  width: bar.w * spec.unitPt * 1pt,
                  height: spec.heightPt * 1pt,
                  fill: bar-ink,
                  stroke: none,
                ),
              )
            ]
          ]
        ]
      ]
      #if spec.displayText != "" [
        #block(above: 2pt, below: 0pt)[
          #text(font: mono-fonts, size: 6.4pt, weight: "bold", tracking: 0.14em, fill: ink-black)[#spec.displayText]
        ]
      ]
    ]
  } else {
    // invalid：明確顯示格式提示框，絕不靜默退回假條碼誤導使用者
    align(alignment)[
      #block(above: 0pt, below: 0pt, width: 100%)[
        #box(
          width: 100%,
          fill: white,
          stroke: (paint: ink-muted, thickness: 0.65pt, dash: "dashed"),
          inset: (x: 8pt, y: 4.5pt),
        )[
          #text(font: mono-fonts, size: 6.0pt, weight: "bold", tracking: 0.08em, fill: bar-ink)[
            #spec.typeLabel · 格式未完成
          ]\
          #v(1.5pt)
          #text(font: sans-fonts, size: 6.0pt, fill: luma(80))[
            #spec.errorMessage
          ]
        ]
      ]
    ]
  }
}
