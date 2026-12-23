// 05 季節插畫金句海報（Botanical / Editorial Quote Poster）
// 實機校準：支援白底插畫 whiteClip 無框融合與 1-bit / 16 階切換，雙活版外框，全文 >= 6.0pt

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device
#let slot = data.imageSlot

#let page-w = px-to-in(device.width, device.ppi)
#let page-h = px-to-in(device.height, device.ppi)
#let img-w = px-to-in(slot.widthPx, device.ppi)
#let img-h = px-to-in(slot.heightPx, device.ppi)

#set page(
  width: page-w,
  height: page-h,
  margin: (top: 17pt, bottom: 24pt, left: 18pt, right: 18pt),
  fill: white,
  background: {
    place(
      center + horizon,
      rect(
        width: page-w - 16pt,
        height: page-h - 16pt,
        stroke: 0.9pt + black,
      ),
    )
    place(
      center + horizon,
      rect(
        width: page-w - 20.5pt,
        height: page-h - 20.5pt,
        stroke: 0.45pt + black,
      ),
    )
  },
  footer-descent: 3pt,
  footer: [
    #align(center)[
      #let footer-parts = ()
      #if data.colophon != "" { footer-parts.push(upper(data.colophon)) }
      #footer-parts.push(data.printSpec)
      #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: ink-secondary)[
        #footer-parts.join(" · ")
      ]
    ]
  ],
)

#set text(
  font: serif-fonts,
  size: 8pt,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

// ── 頂部節氣印記與日期 ──
#let term-meta = ()
#if data.termEn != "" { term-meta.push(upper(data.termEn)) }
#if data.date != "" { term-meta.push(data.date) }
#if data.termZh != "" or term-meta.len() > 0 [
  #grid(
    columns: (auto, 1fr, auto),
    column-gutter: 6pt,
    align: (left + horizon, center + horizon, right + horizon),
    if data.termZh != "" [
      #box(fill: ink-black, inset: (x: 5pt, y: 2pt))[
        #text(font: serif-fonts, size: 7pt, weight: "bold", tracking: 0.16em, fill: white)[#data.termZh]
      ]
    ],
    line(length: 100%, stroke: 0.6pt + black),
    if term-meta.len() > 0 [
      #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.1em, fill: ink-black)[
        #term-meta.join(" · ")
      ]
    ],
  )
  #v(5.5pt)
]

// ── 中央無框插畫（白底自然融合，1:1 精準像素對齊） ──
#align(center)[
  #image(data.imagePath, width: img-w, height: img-h, fit: "stretch")
]

#v(3.5pt)

// ── 活版裝飾分隔線 ──
#grid(
  columns: (1fr, auto, 1fr),
  column-gutter: 8pt,
  align: horizon,
  line(length: 100%, stroke: 0.65pt + black),
  text(font: serif-fonts, size: 7.5pt, fill: ink-black)[◆],
  line(length: 100%, stroke: 0.65pt + black),
)

#v(6pt)

// ── 語錄正文與出處 ──
#align(center)[
  #block(width: 92%, below: 5.5pt)[
    #text(font: serif-fonts, size: 10pt, weight: "bold", tracking: 0.05em, fill: ink-black)[
      #par(leading: 0.65em, justify: false)[#data.quote]
    ]
  ]
  #if data.quoteEn != "" [
    #text(font: latin-serif, size: 6.8pt, style: "italic", fill: ink-strong)[#data.quoteEn]
    #v(5pt)
  ]
  #if data.author != "" [
    #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.08em, fill: ink-black)[
      — #data.author —
    ]
  ]
]
