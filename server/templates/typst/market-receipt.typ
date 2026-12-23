// 03 復古熱感紙收據・採買便條（Thermal Receipt Market List）
// 實機校準升級：30cm 閱讀 — 品項與備註 >= 6.0pt、所有文字 <= L120、列間無雜訊、純向量條碼

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device

#let dashed-rule() = {
  v(2.5pt)
  line(length: 100%, stroke: stroke-dash)
  v(2.5pt)
}

#let double-rule() = {
  v(2pt)
  line(length: 100%, stroke: 0.75pt + black)
  v(1.2pt)
  line(length: 100%, stroke: 0.75pt + black)
  v(3pt)
}

#let bars = (2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 1, 2, 1, 3, 1, 2, 2, 1)

#set page(
  width: px-to-in(device.width, device.ppi),
  height: px-to-in(device.height, device.ppi),
  margin: (top: 11pt, bottom: 56pt, left: 15pt, right: 15pt),
  fill: white,
  footer-descent: 8pt,
  footer: [
    #double-rule()
    #v(2pt)
    #align(center)[
      #stack(
        dir: ltr,
        spacing: 1.2pt,
        ..bars.map(w => rect(width: w * 0.95pt, height: 14pt, fill: ink-black))
      )
      #if data.barcodeLabel != "" [
        #v(2.5pt)
        #text(font: mono-fonts, size: 6pt, tracking: 0.14em, fill: ink-secondary)[#data.barcodeLabel]\
      ]
      #if data.footerNote != "" [
        #v(2pt)
        #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.1em, fill: ink-black)[\*\*\* #upper(data.footerNote) \*\*\*]
      ]
    ]
  ],
)

#set text(
  font: mono-fonts,
  size: 6.6pt,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

#set par(leading: 0.48em, spacing: 0.3em)

// ── 頂部鋸齒邊裝飾 ──
#align(center)[
  #text(size: 5.5pt, tracking: 0.2em, fill: ink-muted)[
    ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲ ▲
  ]
]
#v(3pt)

// ── 商店標頭 ──
#let order-meta = ()
#if data.date != "" { order-meta.push(data.date) }
#if data.orderNo != "" { order-meta.push("ORDER #" + data.orderNo) }
#align(center)[
  #if data.storeName != "" [
    #text(size: 11.5pt, weight: "bold", tracking: 0.12em, fill: ink-black)[#upper(data.storeName)]\
    #v(1.5pt)
  ]
  #if data.storeSubtitle != "" [
    #text(size: 6.2pt, weight: "bold", tracking: 0.08em, fill: ink-secondary)[#data.storeSubtitle]\
    #v(1.5pt)
  ]
  #if order-meta.len() > 0 [
    #text(size: 6pt, fill: ink-secondary)[#order-meta.join("  ·  ")]
  ]
]

#double-rule()

// ── 欄位標頭 ──
#grid(
  columns: (13pt, 1fr, auto),
  text(size: 6pt, weight: "bold", fill: ink-secondary)[OK],
  text(size: 6pt, weight: "bold", fill: ink-secondary)[ITEM · 品項],
  text(size: 6pt, weight: "bold", fill: ink-secondary)[QTY],
)
#dashed-rule()

// ── 分區採買項目 ──
#for section in data.sections [
  #let visible-items = section.items.filter(it => it.name != "" or it.memo != "" or it.qty != "")
  #if section.category != "" or visible-items.len() > 0 [
    #if section.category != "" [
      #v(1pt)
      #text(size: 6.2pt, weight: "bold", tracking: 0.08em, fill: ink-black)[
        \[ #section.category \]
      ]
      #v(3pt)
    ]
    #for (idx, item) in visible-items.enumerate() [
      #grid(
        columns: (13pt, 1fr, auto),
        align: (left + horizon, left + horizon, right + horizon),
        box(width: 7pt, height: 7pt, stroke: 0.75pt + black),
        [
          #text(font: sans-fonts, size: 7pt, weight: "medium", fill: ink-black)[#item.name]
          #if item.memo != "" [
            #h(3.5pt)
            #text(font: sans-fonts, size: 6pt, fill: ink-secondary)[#item.memo]
          ]
        ],
        text(size: 6.6pt, weight: "bold", fill: ink-black)[#item.qty],
      )
      #if idx < visible-items.len() - 1 [
        #v(1.8pt)
        #line(length: 100%, stroke: stroke-item)
        #v(1.8pt)
      ] else [
        #v(2pt)
      ]
    ]
    #dashed-rule()
  ]
]

// ── 彙總列 ──
#let item-total = data.sections.map(s => s.items.filter(it => it.name != "" or it.memo != "" or it.qty != "").len()).sum(default: 0)
#grid(
  columns: (1fr, auto),
  text(size: 7pt, weight: "bold", fill: ink-black)[TOTAL ITEMS],
  text(size: 7.8pt, weight: "bold", fill: ink-black)[#str(item-total) PCS],
)

#if data.reminder != "" [
  #v(4pt)
  #box(
    width: 100%,
    stroke: 0.7pt + black,
    inset: 5pt,
  )[
    #text(size: 6pt, weight: "bold", fill: ink-black)[MEMO: ]
    #text(font: sans-fonts, size: 6.2pt, fill: ink-black)[#data.reminder]
  ]
]
