// 04 藝廊展覽攝影海報（Gallery Exhibition Poster）
// 實機校準：支援 1-bit Atkinson 印刷點陣與 16 階銀鹽灰階即時切換，1:1 物理像素對齊，全文 >= 6.0pt

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device
#let slot = data.imageSlot

#let img-w = px-to-in(slot.widthPx, device.ppi)
#let img-h = px-to-in(slot.heightPx, device.ppi)

#set page(
  width: px-to-in(device.width, device.ppi),
  height: px-to-in(device.height, device.ppi),
  margin: (top: 12pt, bottom: 20pt, left: 13pt, right: 13pt),
  fill: white,
  footer-descent: 4.5pt,
  footer: [
    #line(length: 100%, stroke: stroke-section)
    #v(2.5pt)
    #grid(
      columns: (1fr, auto),
      column-gutter: 8pt,
      text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.05em, fill: ink-black)[
        #data.credit
      ],
      text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.05em, fill: ink-secondary)[
        #data.printSpec · #device.label
      ],
    )
  ],
)

#set text(
  font: sans-fonts,
  size: 7.4pt,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

#set par(leading: 0.52em, spacing: 0.35em, justify: false)

// ── 頂部美術館展覽標頭 ──
#let header-meta = ()
#if data.date != "" { header-meta.push(data.date) }
#if data.location != "" { header-meta.push(upper(data.location)) }
#if data.badge != "" or header-meta.len() > 0 [
  #grid(
    columns: (auto, 1fr),
    column-gutter: 6pt,
    align: (left + horizon, right + horizon),
    if data.badge != "" [
      #box(fill: ink-black, inset: (x: 5pt, y: 2pt))[
        #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: white)[
          #upper(data.badge)
        ]
      ]
    ],
    text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.08em, fill: ink-black)[
      #header-meta.join(" · ")
    ],
  )
  #v(4pt)
  #line(length: 100%, stroke: 1.1pt + black)
  #v(6.5pt)
]

// ── 主視覺相框（1:1 精準對應螢幕像素） ──
#align(center)[
  #box(
    stroke: 0.9pt + black,
    inset: 3pt,
    fill: white,
  )[
    #image(data.imagePath, width: img-w, height: img-h, fit: "stretch")
  ]
]

#v(7.5pt)

// ── 作品銘牌與策展短文 ──
#grid(
  columns: (1fr, auto),
  column-gutter: 8pt,
  align: (left + bottom, right + bottom),
  [
    #if data.title != "" [
      #block(below: 4pt, text(font: serif-fonts, size: 15pt, weight: "bold", tracking: 0.04em, fill: ink-black)[
        #data.title
      ])
    ]
    #if data.subtitle != "" [
      #text(font: latin-serif, size: 7.2pt, style: "italic", fill: ink-strong)[
        #data.subtitle
      ]
    ]
  ],
  if data.plateNo != "" [
    #box(
      stroke: 0.8pt + black,
      inset: (x: 5pt, y: 2.5pt),
    )[
      #align(center)[
        #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.1em, fill: ink-black)[PLATE]\
        #v(0.5pt)
        #text(font: latin-serif, size: 8.5pt, weight: "bold", fill: ink-black)[#data.plateNo]
      ]
    ]
  ],
)

#if data.caption != "" [
  #v(5pt)
  #line(length: 100%, stroke: stroke-dash)
  #v(4.5pt)
  #text(font: serif-fonts, size: 7.4pt, fill: ink-black)[
    #par(leading: 0.56em)[#data.caption]
  ]
]
