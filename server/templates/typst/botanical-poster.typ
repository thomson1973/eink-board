// 05 季節插畫金句海報（Botanical / Editorial Quote Poster）
// 實機校準：支援白底插畫 whiteClip 無框融合與 1-bit / 16 階切換，雙活版外框，全文 >= 6.0pt
// 多尺寸自適應：雙框邊距、圖文留白與金句寬度依物理螢幕比例協調縮放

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

#set page(
  width: page-w,
  height: page-h,
  margin: (top: 17pt * s, bottom: 24pt * s, left: 18pt * s, right: 18pt * s),
  fill: white,
  background: {
    place(
      center + horizon,
      rect(
        width: page-w - 16pt * s,
        height: page-h - 16pt * s,
        stroke: (paint: black, thickness: 0.9pt * calc.sqrt(s)),
      ),
    )
    place(
      center + horizon,
      rect(
        width: page-w - 20.5pt * s,
        height: page-h - 20.5pt * s,
        stroke: (paint: black, thickness: 0.45pt * calc.sqrt(s)),
      ),
    )
  },
  footer-descent: 3pt * s,
  footer: [
    #align(center)[
      #let footer-parts = ()
      #if data.colophon != "" { footer-parts.push(upper(data.colophon)) }
      #footer-parts.push(data.printSpec)
      #text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.12em, fill: ink-secondary)[
        #footer-parts.join(" · ")
      ]
    ]
  ],
)

#set text(
  font: serif-fonts,
  size: 8pt * ts,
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
    column-gutter: 6pt * s,
    align: (left + horizon, center + horizon, right + horizon),
    if data.termZh != "" [
      #box(fill: ink-black, inset: (x: 5pt * ts, y: 2pt * ts))[
        #text(font: serif-fonts, size: 7pt * ts, weight: "bold", tracking: 0.16em, fill: white)[#data.termZh]
      ]
    ],
    line(length: 100%, stroke: (paint: black, thickness: 0.6pt * calc.sqrt(s))),
    if term-meta.len() > 0 [
      #text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.1em, fill: ink-black)[
        #term-meta.join(" · ")
      ]
    ],
  )
  #v(6.5pt * s)
]

// ── 中央無框插畫（白底自然融合，1:1 精準像素對齊） ──
#align(center)[
  #image(data.imagePath, width: img-w, height: img-h, fit: "stretch")
]

#v(7.5pt * s)

// ── 活版裝飾分隔線與語錄（以插畫視覺寬度為基準置中，不向外突出） ──
#let content-w = page-w - 36pt * s
#let caption-band-w = calc.min(content-w, img-w + 16pt * s)
#align(center)[
  #block(width: caption-band-w, below: 7.5pt * s)[
    #grid(
      columns: (1fr, auto, 1fr),
      column-gutter: 8pt * s,
      align: horizon,
      line(length: 100%, stroke: (paint: black, thickness: 0.65pt * calc.sqrt(s))),
      text(font: serif-fonts, size: 7.5pt * ts, fill: ink-black)[◆],
      line(length: 100%, stroke: (paint: black, thickness: 0.65pt * calc.sqrt(s))),
    )
  ]

  #let quote-is-handwriting = data.at("quoteFont", default: "serif-bold") == "handwriting"
  #block(width: caption-band-w, below: 5.5pt * s)[
    #if quote-is-handwriting [
      #text(
        font: handwriting-fonts,
        size: 14.5pt * ts,
        weight: "regular",
        stroke: handwriting-stroke(ink-black, scale: calc.sqrt(s)),
        tracking: 0.04em,
        fill: ink-black,
      )[
        #par(leading: 0.56em, justify: false)[#data.quote]
      ]
    ] else [
      #text(font: serif-fonts, size: 10pt * ts, weight: "bold", tracking: 0.05em, fill: ink-black)[
        #par(leading: 0.65em, justify: false)[#data.quote]
      ]
    ]
  ]
  #if data.quoteEn != "" [
    #block(width: caption-band-w, below: 5.5pt * s)[
      #text(font: latin-serif, size: 6.8pt * ts, style: "italic", fill: ink-strong)[#data.quoteEn]
    ]
  ]
  #if data.author != "" [
    #text(font: mono-fonts, size: 6pt * ts, weight: "bold", tracking: 0.08em, fill: ink-black)[
      — #data.author —
    ]
  ]
]
