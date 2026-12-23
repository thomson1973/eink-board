// 01 廚房高對比食譜卡（High-Contrast Kitchen Recipe Card）
// 實機規格：50cm 流理台距離 — 食材雙欄 7.2pt + 步驟單欄 7.5pt，純黑墨水為主、標籤與註解 >= 6.0pt

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device

#set page(
  width: px-to-in(device.width, device.ppi),
  height: px-to-in(device.height, device.ppi),
  margin: (top: 11pt, bottom: 20pt, left: 12pt, right: 12pt),
  fill: white,
  footer-descent: 4pt,
  footer: [
    #line(length: 100%, stroke: stroke-section)
    #v(2.5pt)
    #grid(
      columns: (1fr, auto),
      text(font: serif-fonts, size: 6.2pt, weight: "bold", fill: ink-black)[#data.source],
      text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.06em, fill: ink-black)[
        #if data.cardNo != "" [NO. #data.cardNo · ]#device.label
      ],
    )
  ],
)

#set text(
  font: sans-fonts,
  size: 7.5pt,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

#set par(leading: 0.45em, spacing: 0.35em, justify: false)

// ── 頂部高對比元資訊帶 ──
#let meta-parts = ()
#if data.prepTime != "" { meta-parts.push(data.prepTime + " 備料") }
#if data.cookTime != "" { meta-parts.push(data.cookTime + " 烹調") }
#if data.servings != "" { meta-parts.push(data.servings) }
#grid(
  columns: (auto, 1fr),
  column-gutter: 6pt,
  align: (left + horizon, right + horizon),
  box(fill: ink-black, inset: (x: 5pt, y: 2pt))[
    #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: white)[RECIPE]
  ],
  text(font: mono-fonts, size: 6.4pt, weight: "bold", fill: ink-black)[
    #meta-parts.join(" · ")
  ],
)
#v(3.5pt)
#line(length: 100%, stroke: 1.35pt + black)
#v(5pt)

// ── 大號高對比料理名 ──
#if data.title != "" [
  #block(below: 5pt, text(font: serif-fonts, size: 16.5pt, weight: "bold", tracking: 0.03em, fill: ink-black)[
    #data.title
  ])
]
#if data.subtitle != "" [
  #block(below: 6.5pt, text(font: latin-serif, size: 7pt, style: "italic", fill: ink-strong)[
    #data.subtitle
  ])
]

// ── 食材區：實線外框＋雙欄精簡速查 ──
#let visible-ingredients = data.ingredients.filter(item => item.name != "" or item.amount != "")
#if visible-ingredients.len() > 0 [
  #block(
    width: 100%,
    below: 6.5pt,
    stroke: 1pt + black,
    inset: (x: 7pt, y: 5pt),
  )[
    #grid(
      columns: (auto, 1fr),
      column-gutter: 6pt,
      align: (left + horizon, right + horizon),
      text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.1em, fill: ink-black)[INGREDIENTS · 食材],
      line(length: 100%, stroke: 0.6pt + black),
    )
    #v(3.5pt)
    #grid(
      columns: (1fr, 1fr),
      column-gutter: 9pt,
      row-gutter: 3pt,
      ..visible-ingredients.map(item => grid(
        columns: (1fr, auto),
        column-gutter: 2pt,
        align: (left + bottom, right + bottom),
        text(size: 7.2pt, weight: "medium", fill: ink-black)[#item.name],
        text(font: mono-fonts, size: 6.8pt, weight: "bold", fill: ink-black)[#item.amount],
      ))
    )
  ]
]

// ── 料理步驟：單欄大字（7.5pt 舒適遠讀） ──
#let visible-steps = data.steps.filter(s => s.title != "" or s.body != "")
#if visible-steps.len() > 0 [
  #block(below: 4.5pt)[
    #grid(
      columns: (auto, 1fr),
      column-gutter: 6pt,
      align: (left + horizon, right + horizon),
      box(fill: ink-black, inset: (x: 5pt, y: 1.8pt))[
        #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.1em, fill: white)[STEPS · 步驟]
      ],
      line(length: 100%, stroke: 0.8pt + black),
    )
  ]
]

#for (idx, step) in visible-steps.enumerate() [
  #let stepNum = if idx + 1 < 10 { "0" + str(idx + 1) } else { str(idx + 1) }
  #block(below: if idx < visible-steps.len() - 1 { 3.2pt } else { 0pt })[
    #grid(
      columns: (16pt, 1fr),
      column-gutter: 5pt,
      align: (left + top, left + top),
      box(
        width: 15pt,
        height: 13pt,
        fill: ink-black,
      )[
        #align(center + horizon, text(font: mono-fonts, size: 7.2pt, weight: "bold", fill: white)[#stepNum])
      ],
      [
        #if step.title != "" or step.time != "" [
          #block(below: 2.8pt)[
            #text(font: sans-fonts, size: 8.2pt, weight: "bold", fill: ink-black)[#step.title]
            #if step.time != "" [
              #h(4.5pt)
              #box(stroke: 0.75pt + black, inset: (x: 3pt, y: 0.8pt))[
                #text(font: mono-fonts, size: 6pt, weight: "bold", fill: ink-black)[#step.time]
              ]
            ]
          ]
        ]
        #if step.body != "" [
          #text(font: sans-fonts, size: 7.5pt, fill: ink-black)[
            #par(leading: 0.5em)[#step.body]
          ]
        ]
      ],
    )
  ]
  #if idx < visible-steps.len() - 1 [
    #block(below: 4pt, line(length: 100%, stroke: stroke-item))
  ]
]

#if data.tip != "" [
  #v(6pt)
  #block(
    width: 100%,
    stroke: (left: 2.8pt + black, top: 0.6pt + black, right: 0.6pt + black, bottom: 0.6pt + black),
    inset: (left: 7pt, right: 6pt, y: 4.5pt),
  )[
    #text(font: mono-fonts, size: 6.2pt, weight: "bold", fill: ink-black)[TIP · ]
    #text(font: serif-fonts, size: 7pt, weight: "bold", fill: ink-black)[#data.tip]
  ]
]
