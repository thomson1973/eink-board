// 04 藝廊展覽攝影海報（Gallery Exhibition Poster）
// 實機校準：支援 1-bit Atkinson 印刷點陣與 16 階銀鹽灰階即時切換，1:1 物理像素對齊，全文 >= 6.0pt
// 多尺寸自適應：左右邊距精準鎖定相框外緣，確保標頭、主圖、文字與頁尾全尺寸齊寬並具充裕留白

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device
#let slot = data.imageSlot

#let page-w = px-to-in(device.width, device.ppi)
#let page-h = px-to-in(device.height, device.ppi)
#let img-w = px-to-in(slot.widthPx, device.ppi)
#let img-h = px-to-in(slot.heightPx, device.ppi)

#let s = layout-scale(device)
#let ts = type-scale(device)

#let frame-inset = 3pt * s
#let frame-stroke-w = 0.9pt * calc.sqrt(s)
#let frame-w = img-w + frame-inset * 2 + frame-stroke-w * 2
#let side-margin = calc.max(12pt * s, (page-w - frame-w) / 2)

#set page(
  width: page-w,
  height: page-h,
  margin: (top: 12pt * s, bottom: 20pt * s, left: side-margin, right: side-margin),
  fill: white,
  footer-descent: 4.5pt * s,
  footer: [
    #line(length: 100%, stroke: (paint: black, thickness: 0.75pt * calc.sqrt(s)))
    #v(2.8pt * s)
    #grid(
      columns: (1fr, auto),
      column-gutter: 8pt * s,
      text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.05em, fill: ink-black)[
        #data.credit
      ],
      text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.05em, fill: ink-secondary)[
        #data.printSpec · #device.label
      ],
    )
  ],
)

#set text(
  font: sans-fonts,
  size: 7.4pt * ts,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

#set par(leading: 0.56em, spacing: 0.35em, justify: false)

// ── 頂部美術館展覽標頭（與下方相框完全齊寬） ──
#let header-meta = ()
#if data.date != "" { header-meta.push(data.date) }
#if data.location != "" { header-meta.push(upper(data.location)) }
#if data.badge != "" or header-meta.len() > 0 [
  #grid(
    columns: (auto, 1fr),
    column-gutter: 6pt * s,
    align: (left + horizon, right + horizon),
    if data.badge != "" [
      #box(fill: ink-black, inset: (x: 5pt * ts, y: 2pt * ts))[
        #text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.12em, fill: white)[
          #upper(data.badge)
        ]
      ]
    ],
    text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.08em, fill: ink-black)[
      #header-meta.join(" · ")
    ],
  )
  #v(4pt * s)
  #line(length: 100%, stroke: (paint: black, thickness: 1.1pt * calc.sqrt(s)))
  #v(7pt * s)
]

// ── 主視覺相框（1:1 精準對應螢幕像素） ──
#align(center)[
  #box(
    stroke: (paint: black, thickness: frame-stroke-w),
    inset: frame-inset,
    fill: white,
  )[
    #image(data.imagePath, width: img-w, height: img-h, fit: "stretch")
  ]
]

#v(10.5pt * s)

// ── 作品銘牌與策展短文（與相框左右外緣嚴格對齊） ──
#grid(
  columns: (1fr, auto),
  column-gutter: 8pt * s,
  align: (left + bottom, right + bottom),
  [
    #if data.title != "" [
      #block(below: 4pt * s, text(font: serif-fonts, size: 15pt * ts, weight: "bold", tracking: 0.04em, fill: ink-black)[
        #data.title
      ])
    ]
    #if data.subtitle != "" [
      #text(font: latin-serif, size: 7.2pt * ts, style: "italic", fill: ink-strong)[
        #data.subtitle
      ]
    ]
  ],
  if data.plateNo != "" [
    #box(
      stroke: (paint: black, thickness: 0.8pt * calc.sqrt(s)),
      inset: (x: 5pt * ts, y: 2.5pt * ts),
    )[
      #align(center)[
        #text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.1em, fill: ink-black)[PLATE]\
        #v(0.5pt * ts)
        #text(font: latin-serif, size: 8.5pt * ts, weight: "bold", fill: ink-black)[#data.plateNo]
      ]
    ]
  ],
)

#if data.caption != "" [
  #v(5.5pt * s)
  #line(length: 100%, stroke: (paint: black, thickness: 0.45pt * calc.sqrt(s), dash: (2pt * s, 2pt * s)))
  #v(5pt * s)
  #text(font: serif-fonts, size: 7.4pt * ts, fill: ink-black)[
    #par(leading: 0.58em)[#data.caption]
  ]
]
