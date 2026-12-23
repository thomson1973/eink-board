// 02 書桌專注工作卡（Analog Focus Card）
// 實機校準升級：30cm 桌邊閱讀 — 全文 >= 6.0pt、灰階文字 <= L120、列間採 0.35pt + L175、區塊採純黑線

#import "design-tokens.typ": *

#let data = json(bytes(sys.inputs.data))
#let device = data.device

#let crop-len = 5pt
#let crop-stroke = 0.5pt + ink-muted

#set page(
  width: px-to-in(device.width, device.ppi),
  height: px-to-in(device.height, device.ppi),
  margin: (top: 14pt, bottom: 24pt, left: 14pt, right: 14pt),
  fill: white,
  background: {
    place(top + left, dx: 8pt, dy: 8pt, line(length: crop-len, stroke: crop-stroke))
    place(top + left, dx: 8pt, dy: 8pt, line(angle: 90deg, length: crop-len, stroke: crop-stroke))
    place(top + right, dx: -8pt, dy: 8pt, line(length: crop-len, stroke: crop-stroke))
    place(top + right, dx: -8pt, dy: 8pt, line(angle: 90deg, length: crop-len, stroke: crop-stroke))
    place(bottom + left, dx: 8pt, dy: -8pt, line(length: crop-len, stroke: crop-stroke))
    place(bottom + left, dx: 8pt, dy: -8pt, line(angle: -90deg, length: crop-len, stroke: crop-stroke))
    place(bottom + right, dx: -8pt, dy: -8pt, line(length: crop-len, stroke: crop-stroke))
    place(bottom + right, dx: -8pt, dy: -8pt, line(angle: -90deg, length: crop-len, stroke: crop-stroke))
  },
  footer-descent: 5pt,
  footer: [
    #line(length: 100%, stroke: stroke-section)
    #v(2.5pt)
    #grid(
      columns: (1fr, auto),
      text(font: latin-serif, size: 6.4pt, style: "italic", fill: ink-secondary)[Less, but better.],
      text(font: mono-fonts, size: 6pt, tracking: 0.08em, fill: ink-secondary)[CARD · #data.cardCode],
    )
  ],
)

#set text(
  font: sans-fonts,
  size: 7pt,
  fill: ink-black,
  lang: "zh",
  region: "tw",
)

#set par(leading: 0.52em, spacing: 0.4em)

// ── 頂部：大型日曆日期區塊 ──
#grid(
  columns: (auto, 1fr),
  column-gutter: 10pt,
  align: (left + bottom, right + bottom),
  [
    #text(font: latin-serif, size: 32pt, weight: "bold", fill: ink-black)[#data.day]
  ],
  [
    #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: ink-secondary)[
      #upper(data.monthYear) · #upper(data.weekdayEn)
    ]\
    #v(1.5pt)
    #text(font: serif-fonts, size: 9.8pt, weight: "bold", fill: ink-black)[#data.weekdayZh]\
    #v(2.5pt)
    #box(fill: ink-black, inset: (x: 5pt, y: 1.8pt))[
      #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: white)[TODAY'S FOCUS]
    ]
  ],
)

#v(5pt)
#line(length: 100%, stroke: 1.1pt + black)
#v(8pt)

// ── 今日一句主題意圖（Intention） ──
#if data.intention != "" [
  #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: ink-secondary)[INTENTION]\
  #v(2.5pt)
  #text(font: serif-fonts, size: 8.6pt, weight: "bold", fill: ink-black)[
    「#data.intention」
  ]
  #v(8pt)
]

// ── 核心任務清單（克制於 3–5 件） ──
#let visible-tasks = data.tasks.filter(t => t.title != "" or t.detail != "")
#grid(
  columns: (1fr, auto),
  text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: ink-black)[KEY PRIORITIES],
  text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.08em, fill: ink-secondary)[
    #str(visible-tasks.len()) ITEMS
  ],
)
#v(4pt)
#line(length: 100%, stroke: stroke-section)

#for (idx, task) in visible-tasks.enumerate() [
  #block(
    width: 100%,
    below: 0pt,
    stroke: if idx > 0 { (top: stroke-item) } else { none },
    inset: (top: 5.5pt, bottom: 5.5pt),
  )[
    #grid(
      columns: (11pt, 1fr, auto),
      column-gutter: 5pt,
      align: (left + top, left + top, right + top),
      move(dy: 1.2pt, box(
        width: 8pt,
        height: 8pt,
        stroke: 0.8pt + black,
        fill: if task.done { ink-black } else { white },
      )[
        #if task.done [
          #align(center + horizon, text(fill: white, size: 6pt, weight: "bold")[✓])
        ]
      ]),
      [
        #text(
          font: sans-fonts,
          size: 7.5pt,
          weight: if task.primary { "bold" } else { "medium" },
          fill: if task.done { ink-muted } else { ink-black },
        )[
          #if task.done [#strike[#task.title]] else [#task.title]
        ]
        #if task.detail != "" [
          #v(1.5pt)
          #text(font: sans-fonts, size: 6.2pt, fill: if task.done { ink-muted } else { ink-secondary })[#task.detail]
        ]
      ],
      [
        #if task.tag != "" [
          #box(
            stroke: 0.6pt + ink-black,
            inset: (x: 3.5pt, y: 1.2pt),
          )[
            #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.06em, fill: ink-black)[#task.tag]
          ]
        ]
      ],
    )
  ]
]
#line(length: 100%, stroke: stroke-section)

#let visible-notes = data.notes.filter(n => n != "")
#if visible-notes.len() > 0 [
  #v(8pt)
  #text(font: mono-fonts, size: 6pt, weight: "bold", tracking: 0.12em, fill: ink-black)[NOTES · 備忘]
  #v(4pt)
  #for note in visible-notes [
    #grid(
      columns: (9pt, 1fr),
      column-gutter: 3pt,
      text(font: serif-fonts, size: 6.8pt, fill: ink-secondary)[—],
      text(font: serif-fonts, size: 6.8pt, fill: ink-strong)[#note],
    )
    #v(2.5pt)
    #line(length: 100%, stroke: stroke-item)
    #v(3.5pt)
  ]
]
