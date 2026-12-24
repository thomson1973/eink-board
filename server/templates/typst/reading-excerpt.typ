// 06 活版書摘筆記卡（Ex Libris Reading Excerpt Card）
// 純文字大留白設計：無圖片干擾，以明體呼吸感、黃金比例重心與克制邊角裝飾呈現書摘與個人筆記
// 實機校準：300 PPI Carta 電子紙，全文 >= 6.0pt，灰階文字 <= L120

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device

#let page-w = px-to-in(device.width, device.ppi)
#let page-h = px-to-in(device.height, device.ppi)

#let align-mode = if data.align == "center" { "center" } else { "left" }
#let frame-style = if data.frameStyle in ("corners", "notched", "minimal") {
  data.frameStyle
} else {
  "corners"
}
#let quote-font-mode = if data.quoteFont in ("serif-bold", "sans-medium", "serif-regular", "handwriting") {
  data.quoteFont
} else {
  "serif-bold"
}

#let quote-is-handwriting = quote-font-mode == "handwriting"
#let quote-font-family = if quote-font-mode == "sans-medium" {
  sans-fonts
} else if quote-is-handwriting {
  handwriting-fonts
} else {
  serif-fonts
}
#let quote-font-weight = if quote-font-mode == "serif-bold" {
  "bold"
} else if quote-font-mode == "sans-medium" {
  "medium"
} else {
  "regular"
}
#let quote-stroke = if quote-is-handwriting { handwriting-stroke(ink-black) } else { none }
#let quote-tracking = if quote-font-mode == "serif-bold" {
  0.05em
} else if quote-font-mode == "sans-medium" or quote-is-handwriting {
  0.04em
} else {
  0.03em
}
#let quote-leading = if quote-is-handwriting {
  0.80em
} else if quote-font-mode == "serif-bold" {
  1.0em
} else {
  0.94em
}

// ── 依字數自動微調主引文字級（支援手動指定；手寫體光學放大 ~1.3x） ──
#let quote-str = str(data.quote)
#let quote-len = quote-str.clusters().len()
#let base-quote-size = if data.fontSize == "large" {
  12.2pt
} else if data.fontSize == "medium" {
  10.0pt
} else if data.fontSize == "compact" {
  8.4pt
} else {
  if quote-len <= 28 {
    12.4pt
  } else if quote-len <= 64 {
    10.4pt
  } else if quote-len <= 125 {
    9.2pt
  } else {
    8.2pt
  }
}
#let quote-size = if quote-is-handwriting { base-quote-size * 1.32 } else { base-quote-size }

// ── 邊角裝飾繪製函式 ──
#let draw-corners-frame() = {
  let inset = 11pt
  let arm = 11pt
  let inner-arm = 4.5pt
  let inner-off = 14.2pt
  let main-s = 0.8pt + ink-black
  let sub-s = 0.45pt + ink-secondary

  // 左上
  place(top + left, dx: inset, dy: inset, line(length: arm, stroke: main-s))
  place(top + left, dx: inset, dy: inset, line(angle: 90deg, length: arm, stroke: main-s))
  place(top + left, dx: inner-off, dy: inner-off, line(length: inner-arm, stroke: sub-s))
  place(top + left, dx: inner-off, dy: inner-off, line(angle: 90deg, length: inner-arm, stroke: sub-s))

  // 右上
  place(top + right, dx: -inset, dy: inset, line(length: arm, stroke: main-s))
  place(top + right, dx: -inset, dy: inset, line(angle: 90deg, length: arm, stroke: main-s))
  place(top + right, dx: -inner-off, dy: inner-off, line(length: inner-arm, stroke: sub-s))
  place(top + right, dx: -inner-off, dy: inner-off, line(angle: 90deg, length: inner-arm, stroke: sub-s))

  // 左下
  place(bottom + left, dx: inset, dy: -inset, line(length: arm, stroke: main-s))
  place(bottom + left, dx: inset, dy: -inset, line(angle: -90deg, length: arm, stroke: main-s))
  place(bottom + left, dx: inner-off, dy: -inner-off, line(length: inner-arm, stroke: sub-s))
  place(bottom + left, dx: inner-off, dy: -inner-off, line(angle: -90deg, length: inner-arm, stroke: sub-s))

  // 右下
  place(bottom + right, dx: -inset, dy: -inset, line(length: arm, stroke: main-s))
  place(bottom + right, dx: -inset, dy: -inset, line(angle: -90deg, length: arm, stroke: main-s))
  place(bottom + right, dx: -inner-off, dy: -inner-off, line(length: inner-arm, stroke: sub-s))
  place(bottom + right, dx: -inner-off, dy: -inner-off, line(angle: -90deg, length: inner-arm, stroke: sub-s))
}

#let draw-notched-frame() = {
  let inset = 12pt
  let notch = 7pt
  let s = 0.65pt + ink-black

  // 外細框
  place(
    center + horizon,
    rect(
      width: page-w - inset * 2,
      height: page-h - inset * 2,
      stroke: s,
    ),
  )

  // 四角白底遮罩 + 內凹角線，呈現古典活版切角框
  let mask-sz = notch + 1.2pt
  place(top + left, dx: inset - 0.8pt, dy: inset - 0.8pt, rect(width: mask-sz, height: mask-sz, fill: white, stroke: none))
  place(top + left, dx: inset, dy: inset + notch, line(length: notch, stroke: s))
  place(top + left, dx: inset + notch, dy: inset, line(angle: 90deg, length: notch, stroke: s))

  place(top + right, dx: -(inset - 0.8pt), dy: inset - 0.8pt, rect(width: mask-sz, height: mask-sz, fill: white, stroke: none))
  place(top + right, dx: -inset, dy: inset + notch, line(length: notch, stroke: s))
  place(top + right, dx: -(inset + notch), dy: inset, line(angle: 90deg, length: notch, stroke: s))

  place(bottom + left, dx: inset - 0.8pt, dy: -(inset - 0.8pt), rect(width: mask-sz, height: mask-sz, fill: white, stroke: none))
  place(bottom + left, dx: inset, dy: -(inset + notch), line(length: notch, stroke: s))
  place(bottom + left, dx: inset + notch, dy: -inset, line(angle: -90deg, length: notch, stroke: s))

  place(bottom + right, dx: -(inset - 0.8pt), dy: -(inset - 0.8pt), rect(width: mask-sz, height: mask-sz, fill: white, stroke: none))
  place(bottom + right, dx: -inset, dy: -(inset + notch), line(length: notch, stroke: s))
  place(bottom + right, dx: -(inset + notch), dy: -inset, line(angle: -90deg, length: notch, stroke: s))
}

#set page(
  width: page-w,
  height: page-h,
  margin: (top: 28pt, bottom: 26pt, left: 28pt, right: 28pt),
  fill: white,
  background: {
    if frame-style == "corners" {
      draw-corners-frame()
    } else if frame-style == "notched" {
      draw-notched-frame()
    }
  },
)

#set text(
  font: serif-fonts,
  size: quote-size,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

// ── 頂部極簡眉標（大留白中的低調定位點） ──
#if data.eyebrow != "" [
  #if align-mode == "center" [
    #align(center)[
      #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.18em, fill: ink-secondary)[
        #upper(data.eyebrow)
      ]
    ]
  ] else [
    #grid(
      columns: (auto, 1fr),
      column-gutter: 8pt,
      align: horizon,
      text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.16em, fill: ink-secondary)[
        #upper(data.eyebrow)
      ],
      line(length: 100%, stroke: 0.35pt + luma(175)),
    )
  ]
]

// ── 黃金比例光學重心（上 1fr / 下 1.35fr，文字自然安放於略偏上方） ──
#v(1fr)

#if align-mode == "center" [
  #align(center)[
    #if data.quote != "" [
      #block(below: 3pt)[
        #text(font: latin-serif, size: 18pt, fill: ink-muted)[“]
      ]
      #block(width: 92%, below: 0pt)[
        #par(leading: quote-leading, spacing: 0.7em, justify: false)[
          #text(
            font: quote-font-family,
            size: quote-size,
            weight: quote-font-weight,
            stroke: quote-stroke,
            tracking: quote-tracking,
            fill: ink-black,
          )[
            #data.quote
          ]
        ]
      ]
    ]

    #if data.note != "" [
      #v(14pt)
      #grid(
        columns: (18pt, auto, 18pt),
        column-gutter: 6pt,
        align: horizon,
        line(length: 100%, stroke: 0.45pt + ink-muted),
        text(font: serif-fonts, size: 6.5pt, fill: ink-secondary)[◆],
        line(length: 100%, stroke: 0.45pt + ink-muted),
      )
      #v(9pt)
      #block(width: 88%, below: 0pt)[
        #par(leading: 0.78em, spacing: 0.55em, justify: false)[
          #text(font: sans-fonts, size: 7.4pt, fill: ink-strong)[#data.note]
        ]
      ]
    ]
  ]
] else [
  #if data.quote != "" [
    #block(below: 3pt)[
      #text(font: latin-serif, size: 18pt, fill: ink-muted)[“]
    ]
    #block(width: 100%, below: 0pt)[
      #par(leading: quote-leading, spacing: 0.72em, justify: false)[
        #text(
          font: quote-font-family,
          size: quote-size,
          weight: quote-font-weight,
          tracking: quote-tracking,
          fill: ink-black,
        )[
          #data.quote
        ]
      ]
    ]
  ]

  #if data.note != "" [
    #v(16pt)
    #block(
      width: 100%,
      below: 0pt,
      stroke: (left: 1.3pt + ink-black),
      inset: (left: 9pt, top: 2pt, bottom: 2pt),
    )[
      #block(below: 3pt)[
        #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.14em, fill: ink-secondary)[NOTE]
      ]
      #par(leading: 0.76em, spacing: 0.55em, justify: false)[
        #text(font: sans-fonts, size: 7.4pt, fill: ink-strong)[#data.note]
      ]
    ]
  ]
]

#v(1.35fr)

// ── 底部書目出處（嚴格位於邊框安全區內） ──
#let meta-right-parts = ()
#if data.chapter != "" { meta-right-parts.push(data.chapter) }
#if data.progress != "" { meta-right-parts.push(data.progress) }
#if data.date != "" { meta-right-parts.push(data.date) }

#if data.bookTitle != "" or data.author != "" or meta-right-parts.len() > 0 [
  #if align-mode == "center" [
    #align(center)[
      #line(length: 26pt, stroke: 0.6pt + ink-black)
      #v(5.5pt)
      #block(below: 3pt)[
        #if data.bookTitle != "" [
          #text(font: serif-fonts, size: 7.4pt, weight: "regular", tracking: 0.04em, fill: ink-strong)[
            《#data.bookTitle》
          ]
        ]
        #if data.author != "" [
          #if data.bookTitle != "" [#h(4pt)]
          #text(font: serif-fonts, size: 6.8pt, weight: "regular", fill: ink-secondary)[#data.author]
        ]
      ]
      #if meta-right-parts.len() > 0 [
        #text(font: mono-fonts, size: 6pt, tracking: 0.08em, fill: ink-secondary)[
          #meta-right-parts.join(" · ")
        ]
      ]
    ]
  ] else [
    #line(length: 100%, stroke: 0.5pt + ink-muted)
    #v(5pt)
    #grid(
      columns: (1fr, auto),
      column-gutter: 8pt,
      align: (left + bottom, right + bottom),
      [
        #if data.bookTitle != "" [
          #block(below: if data.author != "" { 2pt } else { 0pt })[
            #text(font: serif-fonts, size: 7.3pt, weight: "regular", fill: ink-strong)[《#data.bookTitle》]
          ]
        ]
        #if data.author != "" [
          #text(font: serif-fonts, size: 6.5pt, weight: "regular", fill: ink-secondary)[#data.author]
        ]
      ],
      [
        #if meta-right-parts.len() > 0 [
          #text(font: mono-fonts, size: 6pt, tracking: 0.08em, fill: ink-secondary)[
            #meta-right-parts.join(" · ")
          ]
        ]
      ],
    )
  ]
]
