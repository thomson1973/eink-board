// 07 自由版型工作台（Freeform Studio）
// 策展式自由組版引擎：延續 300 PPI Carta 實機校準（字級 >= 6.0pt、灰階 <= luma(120)）
// 支援頁面框線／邊距／垂直對齊／頁首頁尾與 10 類積木垂直堆疊，並對未知積木安全降級

#import "design-tokens.typ": *
#import "barcode.typ": render-barcode

#let data = json(bytes(sys.inputs.data))
#let device = data.device
#let page-cfg = data.page
#let blocks = data.blocks

#let page-w = px-to-in(device.width, device.ppi)
#let page-h = px-to-in(device.height, device.ppi)

#let s = layout-scale(device)
#let ts = type-scale(device)
#let sw = calc.sqrt(s)

#let theme-mode = page-cfg.at("theme", default: "light")
#let is-dark = theme-mode == "dark"
#let paper-bg = if is-dark { luma(16) } else { white }
#let fg-black = if is-dark { white } else { ink-black }
#let fg-strong = if is-dark { luma(230) } else { ink-strong }
#let fg-secondary = if is-dark { luma(180) } else { ink-secondary }
#let fg-muted = if is-dark { luma(140) } else { ink-muted }
#let fg-item-stroke = if is-dark { 0.35pt + luma(85) } else { stroke-item }
#let frame-main = if is-dark { luma(165) } else { ink-black }
#let frame-sub = if is-dark { luma(110) } else { ink-secondary }

#let frame-style = page-cfg.frame
#let margin-preset = page-cfg.margin
#let v-align = page-cfg.verticalAlign

#let base-margin = if margin-preset == "compact" {
  if frame-style == "none" { 14pt * s } else { 19pt * s }
} else if margin-preset == "generous" {
  34pt * s
} else {
  24pt * s
}

// ── 頁面框線繪製 ──
#let draw-thin-frame() = {
  let inset = 10pt * s
  place(
    center + horizon,
    rect(
      width: page-w - inset * 2,
      height: page-h - inset * 2,
      stroke: (paint: frame-main, thickness: 0.75pt * sw),
    ),
  )
}

#let draw-double-frame() = {
  let outer = 8.5pt * s
  let inner = 11.8pt * s
  place(
    center + horizon,
    rect(
      width: page-w - outer * 2,
      height: page-h - outer * 2,
      stroke: (paint: frame-main, thickness: 0.9pt * sw),
    ),
  )
  place(
    center + horizon,
    rect(
      width: page-w - inner * 2,
      height: page-h - inner * 2,
      stroke: (paint: frame-main, thickness: 0.45pt * sw),
    ),
  )
}

#let draw-corners-frame() = {
  let inset = 10.5pt * s
  let arm = 10.5pt * s
  let inner-arm = 4.2pt * s
  let inner-off = 13.5pt * s
  let main-s = (paint: frame-main, thickness: 0.8pt * sw)
  let sub-s = (paint: frame-sub, thickness: 0.45pt * sw)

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
  let inset = 11pt * s
  let notch = 6.5pt * s
  let line-s = (paint: frame-main, thickness: 0.65pt * sw)
  let mask-sz = notch + 1.2pt * s

  place(
    center + horizon,
    rect(
      width: page-w - inset * 2,
      height: page-h - inset * 2,
      stroke: line-s,
    ),
  )

  place(top + left, dx: inset - 0.8pt * s, dy: inset - 0.8pt * s, rect(width: mask-sz, height: mask-sz, fill: paper-bg, stroke: none))
  place(top + left, dx: inset, dy: inset + notch, line(length: notch, stroke: line-s))
  place(top + left, dx: inset + notch, dy: inset, line(angle: 90deg, length: notch, stroke: line-s))

  place(top + right, dx: -(inset - 0.8pt * s), dy: inset - 0.8pt * s, rect(width: mask-sz, height: mask-sz, fill: paper-bg, stroke: none))
  place(top + right, dx: -inset, dy: inset + notch, line(length: notch, stroke: line-s))
  place(top + right, dx: -(inset + notch), dy: inset, line(angle: 90deg, length: notch, stroke: line-s))

  place(bottom + left, dx: inset - 0.8pt * s, dy: -(inset - 0.8pt * s), rect(width: mask-sz, height: mask-sz, fill: paper-bg, stroke: none))
  place(bottom + left, dx: inset, dy: -(inset + notch), line(length: notch, stroke: line-s))
  place(bottom + left, dx: inset + notch, dy: -inset, line(angle: -90deg, length: notch, stroke: line-s))

  place(bottom + right, dx: -(inset - 0.8pt * s), dy: -(inset - 0.8pt * s), rect(width: mask-sz, height: mask-sz, fill: paper-bg, stroke: none))
  place(bottom + right, dx: -inset, dy: -(inset + notch), line(length: notch, stroke: line-s))
  place(bottom + right, dx: -(inset + notch), dy: -inset, line(angle: -90deg, length: notch, stroke: line-s))
}

#set page(
  width: page-w,
  height: page-h,
  margin: (
    top: base-margin,
    bottom: base-margin,
    left: base-margin,
    right: base-margin,
  ),
  fill: paper-bg,
  background: {
    if frame-style == "thin" {
      draw-thin-frame()
    } else if frame-style == "double" {
      draw-double-frame()
    } else if frame-style == "corners" {
      draw-corners-frame()
    } else if frame-style == "notched" {
      draw-notched-frame()
    }
  },
)

#set text(
  font: serif-fonts,
  size: 8.8pt * ts,
  fill: fg-black,
  lang: "zh",
  region: "tw",
)

// ── 共用映射輔助函式 ──
#let to-h-align(a) = if a == "center" { center } else if a == "right" { right } else { left }

#let to-font(f) = if f == "sans" {
  sans-fonts
} else if f == "mono" {
  mono-fonts
} else if f == "latin-serif" {
  latin-serif
} else if f == "handwriting" {
  handwriting-fonts
} else {
  serif-fonts
}

#let to-text-size(sz) = if sz == "xs" {
  6.2pt * ts
} else if sz == "sm" {
  7.2pt * ts
} else if sz == "lg" {
  11.0pt * ts
} else if sz == "xl" {
  14.0pt * ts
} else if sz == "2xl" {
  18.5pt * ts
} else {
  8.8pt * ts
}

#let to-handwriting-size(sz) = if sz == "xs" {
  8.6pt * ts
} else if sz == "sm" {
  10.2pt * ts
} else if sz == "lg" {
  15.5pt * ts
} else if sz == "xl" {
  20.0pt * ts
} else if sz == "2xl" {
  26.5pt * ts
} else {
  12.6pt * ts
}

#let to-tone(t) = if t == "strong" {
  fg-strong
} else if t == "secondary" {
  fg-secondary
} else if t == "muted" {
  fg-muted
} else {
  fg-black
}

#let to-list-size(sz) = if sz == "sm" {
  7.0pt * ts
} else if sz == "lg" {
  9.8pt * ts
} else {
  8.2pt * ts
}

// ── 頁首／頁尾列 ──
#let bar-has-content(bar) = (
  bar.enabled and (bar.left != "" or bar.center != "" or bar.right != "" or bar.divider)
)

#let render-bar-row(bar) = {
  let sty = content => text(
    font: mono-fonts,
    size: 6.0pt * ts,
    weight: "bold",
    tracking: 0.1em,
    fill: fg-secondary,
  )[#content]

  if bar.left != "" or bar.center != "" or bar.right != "" {
    if bar.center == "" {
      grid(
        columns: (1fr, auto),
        column-gutter: 6pt * s,
        align: (left + horizon, right + horizon),
        if bar.left != "" { sty(bar.left) },
        if bar.right != "" { sty(bar.right) },
      )
    } else if bar.left == "" and bar.right == "" {
      align(center)[#sty(bar.center)]
    } else {
      grid(
        columns: (1fr, auto, 1fr),
        column-gutter: 6pt * s,
        align: (left + horizon, center + horizon, right + horizon),
        if bar.left != "" { sty(bar.left) },
        sty(bar.center),
        if bar.right != "" { sty(bar.right) },
      )
    }
  }
}

// ── 各積木渲染器 ──
#let render-text-block(blk) = {
  let font-fam = to-font(blk.font)
  let is-handwriting = blk.font == "handwriting"
  let sz = if is-handwriting { to-handwriting-size(blk.size) } else { to-text-size(blk.size) }
  let col = to-tone(blk.tone)
  let ha = to-h-align(blk.align)
  let leading = if is-handwriting {
    if blk.size in ("xl", "2xl") { 0.80em } else { 0.78em }
  } else if blk.size in ("xl", "2xl") {
    0.58em
  } else if blk.font == "serif" {
    0.72em
  } else {
    0.64em
  }
  let tracking = if is-handwriting {
    0.04em
  } else if blk.font == "mono" {
    0.05em
  } else if blk.size == "xs" {
    0.08em
  } else if blk.font == "serif" and blk.weight == "bold" {
    0.04em
  } else {
    0em
  }

  let is-italic = blk.font == "latin-serif" and blk.at("italic", default: false)
  let font-style = if is-italic { "italic" } else { "normal" }
  let font-weight = if is-italic or is-handwriting { "regular" } else { blk.weight }
  let text-stroke = if is-handwriting { handwriting-stroke(col, scale: sw) } else { none }

  block(width: 100%, below: 0pt)[
    #align(ha)[
      #par(leading: leading, spacing: 0.5em, justify: false)[
        #text(
          font: font-fam,
          size: sz,
          weight: font-weight,
          style: font-style,
          stroke: text-stroke,
          tracking: tracking,
          fill: col,
        )[#blk.content]
      ]
    ]
  ]
}

#let render-divider-block(blk) = {
  let pct = if blk.widthPct == 30 { 30% } else if blk.widthPct == 60 { 60% } else { 100% }
  let ha = to-h-align(blk.align)

  block(width: 100%, below: 0pt)[
    #align(ha)[
      #if blk.style == "dashed" [
        #line(
          length: pct,
          stroke: (paint: fg-black, thickness: 0.5pt * sw, dash: (2.2pt * s, 2.2pt * s)),
        )
      ] else if blk.style == "double" [
        #block(width: pct, below: 0pt)[
          #line(length: 100%, stroke: (paint: fg-black, thickness: 0.85pt * sw))
          #v(1.6pt * s)
          #line(length: 100%, stroke: (paint: fg-black, thickness: 0.4pt * sw))
        ]
      ] else if blk.style == "ornament" [
        #block(width: pct, below: 0pt)[
          #grid(
            columns: (1fr, auto, 1fr),
            column-gutter: 6pt * s,
            align: horizon,
            line(length: 100%, stroke: (paint: fg-black, thickness: 0.55pt * sw)),
            text(font: serif-fonts, size: 6.5pt * ts, fill: fg-black)[◆],
            line(length: 100%, stroke: (paint: fg-black, thickness: 0.55pt * sw)),
          )
        ]
      ] else [
        #line(length: pct, stroke: (paint: fg-black, thickness: 0.75pt * sw))
      ]
    ]
  ]
}

#let render-spacer-block(blk) = {
  if blk.mode == "flex" {
    v(1fr)
  } else {
    let h = calc.max(2, blk.heightPt)
    v(h * 1pt * s)
  }
}

#let render-list-block(blk) = {
  let items = blk.items.filter(it => it.text.trim() != "")
  if items.len() == 0 {
    return none
  }

  let font-fam = to-font(blk.font)
  let sz = to-list-size(blk.size)
  let ha = to-h-align(blk.align)
  let row-gap = if blk.size == "lg" { 5.5pt * s } else { 4.2pt * s }

  block(width: 100%, below: 0pt)[
    #for (idx, item) in items.enumerate() [
      #let is-checked = blk.style == "checkbox" and item.at("checked", default: false)
      #let text-col = if is-checked { fg-muted } else { fg-black }

      #block(
        width: 100%,
        below: if idx < items.len() - 1 { row-gap } else { 0pt },
      )[
        #if blk.align == "left" [
          #let marker-col = if blk.style == "number" { 15pt * ts } else if blk.style == "checkbox" { 11.5pt * ts } else { 9pt * ts }
          #grid(
            columns: (marker-col, 1fr),
            column-gutter: 4pt * s,
            align: (left + top, left + top),
            if blk.style == "checkbox" [
              #move(dy: 1pt * ts, box(
                width: 7.8pt * ts,
                height: 7.8pt * ts,
                stroke: (paint: fg-black, thickness: 0.75pt * sw),
                fill: if is-checked { fg-black } else { paper-bg },
              )[
                #if is-checked [
                  #align(center + horizon, text(fill: paper-bg, size: 6.0pt * ts, weight: "bold")[✓])
                ]
              ])
            ] else if blk.style == "number" [
              #text(font: mono-fonts, size: calc.max(6.0pt * ts, sz * 0.85), weight: "bold", fill: fg-secondary)[
                #(idx + 1).
              ]
            ] else [
              #text(font: sans-fonts, size: sz, fill: fg-secondary)[•]
            ],
            par(leading: 0.56em, spacing: 0.35em, justify: false)[
              #text(font: font-fam, size: sz, fill: text-col)[
                #if is-checked [#strike[#item.text]] else [#item.text]
              ]
            ],
          )
        ] else [
          #align(ha)[
            #par(leading: 0.56em, spacing: 0.35em, justify: false)[
              #if blk.style == "checkbox" [
                #box(
                  width: 7.2pt * ts,
                  height: 7.2pt * ts,
                  baseline: 12%,
                  stroke: (paint: fg-black, thickness: 0.75pt * sw),
                  fill: if is-checked { fg-black } else { paper-bg },
                )[
                  #if is-checked [
                    #align(center + horizon, text(fill: paper-bg, size: 6.0pt * ts, weight: "bold")[✓])
                  ]
                ]
                #h(4pt * s)
              ] else if blk.style == "number" [
                #text(font: mono-fonts, size: calc.max(6.0pt * ts, sz * 0.85), weight: "bold", fill: fg-secondary)[
                  #(idx + 1).
                ]
                #h(3.5pt * s)
              ] else [
                #text(font: sans-fonts, size: sz, fill: fg-secondary)[•]
                #h(3.5pt * s)
              ]
              #text(font: font-fam, size: sz, fill: text-col)[
                #if is-checked [#strike[#item.text]] else [#item.text]
              ]
            ]
          ]
        ]
      ]
    ]
  ]
}

#let render-datetime-block(blk) = {
  let resolved = blk.resolved
  let ha = to-h-align(blk.align)

  if resolved.raw == "" {
    return none
  }

  block(width: 100%, below: 0pt)[
    #if not resolved.valid [
      #align(ha)[
        #text(font: mono-fonts, size: 7.4pt * ts, fill: fg-strong)[#resolved.raw]
      ]
    ] else if blk.display == "calendar-hero" [
      #if blk.align == "center" [
        #align(center)[
          #text(font: mono-fonts, size: 6.0pt * ts, weight: "bold", tracking: 0.14em, fill: fg-secondary)[
            #upper(resolved.monthYear) · #upper(resolved.weekdayEn)
          ]\
          #v(1pt * s)
          #text(font: latin-serif, size: 28pt * ts, weight: "bold", fill: fg-black)[#resolved.day]\
          #v(1pt * s)
          #text(font: serif-fonts, size: 8.6pt * ts, weight: "bold", fill: fg-black)[#resolved.dateZh]
          #if resolved.time != "" [
            \
            #v(1.5pt * s)
            #text(font: mono-fonts, size: 6.2pt * ts, tracking: 0.1em, fill: fg-secondary)[#resolved.time]
          ]
        ]
      ] else if blk.align == "right" [
        #grid(
          columns: (1fr, auto),
          column-gutter: 9pt * s,
          align: (right + bottom, right + bottom),
          [
            #text(font: mono-fonts, size: 6.0pt * ts, weight: "bold", tracking: 0.12em, fill: fg-secondary)[
              #upper(resolved.monthYear) · #upper(resolved.weekdayEn)
            ]\
            #v(1.5pt * s)
            #text(font: serif-fonts, size: 8.8pt * ts, weight: "bold", fill: fg-black)[#resolved.dateZh]
            #if resolved.time != "" [
              \
              #v(1.5pt * s)
              #text(font: mono-fonts, size: 6.2pt * ts, tracking: 0.08em, fill: fg-secondary)[#resolved.time]
            ]
          ],
          [
            #text(font: latin-serif, size: 28pt * ts, weight: "bold", fill: fg-black)[#resolved.day]
          ],
        )
      ] else [
        #grid(
          columns: (auto, 1fr),
          column-gutter: 9pt * s,
          align: (left + bottom, left + bottom),
          [
            #text(font: latin-serif, size: 28pt * ts, weight: "bold", fill: fg-black)[#resolved.day]
          ],
          [
            #text(font: mono-fonts, size: 6.0pt * ts, weight: "bold", tracking: 0.12em, fill: fg-secondary)[
              #upper(resolved.monthYear) · #upper(resolved.weekdayEn)
            ]\
            #v(1.5pt * s)
            #text(font: serif-fonts, size: 8.8pt * ts, weight: "bold", fill: fg-black)[#resolved.dateZh]
            #if resolved.time != "" [
              \
              #v(1.5pt * s)
              #text(font: mono-fonts, size: 6.2pt * ts, tracking: 0.08em, fill: fg-secondary)[#resolved.time]
            ]
          ],
        )
      ]
    ] else if blk.display == "inline-date" [
      #align(ha)[
        #text(font: mono-fonts, size: 7.6pt * ts, weight: "medium", tracking: 0.08em, fill: fg-strong)[
          #resolved.dotDate
        ]
      ]
    ] else if blk.display == "date-weekday" [
      #align(ha)[
        #text(font: serif-fonts, size: 8.4pt * ts, weight: "bold", tracking: 0.04em, fill: fg-black)[
          #resolved.dotDate · #resolved.weekdayZh
        ]
      ]
    ] else [
      #align(ha)[
        #text(font: mono-fonts, size: 7.6pt * ts, weight: "medium", tracking: 0.06em, fill: fg-black)[
          #resolved.inlineText
        ]
      ]
    ]
  ]
}

#let render-image-block(blk) = {
  let resolved = blk.at("resolved", default: none)
  let status = if resolved != none { resolved.at("status", default: "empty") } else { "empty" }
  if status == "empty" {
    return none
  }

  let ha = to-h-align(blk.at("align", default: "center"))
  let w-in = if resolved != none and resolved.at("widthPx", default: 0) > 0 {
    px-to-in(resolved.widthPx, device.ppi)
  } else {
    100%
  }
  let h-in = if resolved != none and resolved.at("heightPx", default: 0) > 0 {
    px-to-in(resolved.heightPx, device.ppi)
  } else {
    64pt * s
  }
  let caption = blk.at("caption", default: "").trim()

  block(width: 100%, below: 0pt)[
    #align(ha)[
      #if status == "ready" and resolved.at("imagePath", default: none) != none [
        #block(width: w-in, above: 0pt, below: 0pt)[
          #block(above: 0pt, below: 0pt)[#image(resolved.imagePath, width: w-in, height: h-in, fit: "cover")]
          #if caption != "" [
            #block(above: 3.5pt * s, below: 0pt, width: 100%)[
              #align(ha)[
                #text(font: serif-fonts, size: 6.4pt * ts, fill: fg-secondary)[#caption]
              ]
            ]
          ]
        ]
      ] else [
        // 圖片資產已遭刪除：優雅降級為極簡虛線佔位框，不中斷整張卡片渲染
        #let box-h = calc.max(42pt * s, calc.min(h-in, 84pt * s))
        #block(
          width: w-in,
          height: box-h,
          below: 0pt,
          stroke: (paint: fg-muted, thickness: 0.55pt * sw, dash: (2.5pt * s, 2.5pt * s)),
          inset: (x: 8pt * s, y: 6pt * s),
        )[
          #align(center + horizon)[
            #text(font: mono-fonts, size: 6.0pt * ts, weight: "bold", tracking: 0.12em, fill: fg-muted)[
              IMAGE REMOVED
            ]\
            #v(2pt * s)
            #text(font: serif-fonts, size: 7.2pt * ts, fill: fg-secondary)[圖片已移除]
          ]
        ]
      ]
    ]
  ]
}

#let render-callout-block(blk) = {
  let lbl = blk.at("label", default: "").trim()
  let content = blk.at("content", default: "").trim()
  if lbl == "" and content == "" {
    return none
  }

  let font-key = blk.at("font", default: "serif")
  let is-handwriting = font-key == "handwriting"
  let font-fam = to-font(font-key)
  let sz-name = blk.at("size", default: "md")
  let sz = if is-handwriting {
    if sz-name == "sm" {
      10.0pt * ts
    } else if sz-name == "lg" {
      13.6pt * ts
    } else {
      11.8pt * ts
    }
  } else if sz-name == "sm" {
    7.2pt * ts
  } else if sz-name == "lg" {
    9.8pt * ts
  } else {
    8.4pt * ts
  }
  let ha = to-h-align(blk.at("align", default: "left"))

  block(
    width: 100%,
    above: 0pt,
    below: 0pt,
    stroke: (left: 1.8pt * sw + fg-black),
    inset: (left: 9pt * s, top: 2.5pt * s, bottom: 2.5pt * s, right: 2pt * s),
  )[
    #align(ha)[
      #if lbl != "" [
        #block(above: 0pt, below: if content != "" { 3pt * s } else { 0pt })[
          #text(
            font: mono-fonts,
            size: 6.0pt * ts,
            weight: "bold",
            tracking: 0.12em,
            fill: fg-secondary,
          )[#lbl]
        ]
      ]
      #if content != "" [
        #block(above: 0pt, below: 0pt)[
          #par(leading: if is-handwriting { 0.72em } else { 0.66em }, spacing: 0.45em, justify: false)[
            #text(
              font: font-fam,
              size: sz,
              stroke: if is-handwriting { handwriting-stroke(fg-strong, scale: sw) } else { none },
              tracking: if is-handwriting { 0.04em } else { 0em },
              fill: fg-strong,
            )[#content]
          ]
        ]
      ]
    ]
  ]
}

#let render-kv-block(blk) = {
  let items = blk.at("items", default: ()).filter(it => it.at("key", default: "").trim() != "" or it.at("value", default: "").trim() != "")
  if items.len() == 0 {
    return none
  }

  let font-fam = to-font(blk.at("font", default: "sans"))
  let sz-name = blk.at("size", default: "md")
  let sz = if sz-name == "sm" {
    7.0pt * ts
  } else if sz-name == "lg" {
    9.6pt * ts
  } else {
    8.2pt * ts
  }
  let style = blk.at("style", default: "ruled")
  let row-pad = if sz-name == "lg" { 4.2pt * s } else { 3.2pt * s }

  block(width: 100%, below: 0pt)[
    #for (idx, item) in items.enumerate() [
      #let k = item.at("key", default: "").trim()
      #let v = item.at("value", default: "").trim()
      #let is-last = idx == items.len() - 1
      #let key-el = text(font: font-fam, size: sz, weight: "medium", fill: fg-secondary)[#k]
      #let val-el = text(font: font-fam, size: sz, weight: "bold", fill: fg-black)[#v]

      #if style == "ruled" [
        #block(
          width: 100%,
          above: 0pt,
          below: 0pt,
          inset: (
            top: if idx == 0 { 0pt } else { row-pad },
            bottom: if is-last { 0pt } else { row-pad },
          ),
          stroke: if is-last { none } else { (bottom: fg-item-stroke) },
        )[
          #grid(
            columns: (auto, 1fr),
            column-gutter: 10pt * s,
            align: (left + top, right + top),
            key-el,
            val-el,
          )
        ]
      ] else if style == "dotted" [
        #block(
          width: 100%,
          above: 0pt,
          below: if is-last { 0pt } else { row-pad * 1.45 },
        )[
          #grid(
            columns: (auto, 1fr, auto),
            column-gutter: 5pt * s,
            align: (left + bottom, center + bottom, right + bottom),
            key-el,
            if k != "" and v != "" {
              move(
                dy: -2.2pt * s,
                line(
                  length: 100%,
                  stroke: (paint: fg-muted, thickness: 0.45pt * sw, dash: (0.8pt * s, 2.2pt * s)),
                ),
              )
            },
            val-el,
          )
        ]
      ] else [
        #block(
          width: 100%,
          above: 0pt,
          below: if is-last { 0pt } else { row-pad * 1.45 },
        )[
          #grid(
            columns: (auto, 1fr),
            column-gutter: 10pt * s,
            align: (left + top, right + top),
            key-el,
            val-el,
          )
        ]
      ]
    ]
  ]
}

#let render-barcode-block(blk) = {
  let spec = blk.at("resolved", default: none)
  if spec == none or spec.mode == "none" {
    return none
  }

  let ha = to-h-align(blk.at("align", default: "center"))
  let caption = blk.at("caption", default: "").trim()

  block(width: 100%, above: 0pt, below: 0pt)[
    #if caption != "" [
      #block(above: 0pt, below: 3pt * s, width: 100%)[
        #align(ha)[
          #text(
            font: mono-fonts,
            size: 6.0pt * ts,
            weight: "bold",
            tracking: 0.1em,
            fill: fg-secondary,
          )[#caption]
        ]
      ]
    ]
    #render-barcode(
      spec,
      alignment: ha,
      mono-fonts: mono-fonts,
      sans-fonts: sans-fonts,
      ink-black: fg-black,
      ink-secondary: fg-secondary,
      ink-muted: fg-muted,
      bar-ink: ink-black,
    )
  ]
}

#let render-qrcode-block(blk) = {
  let spec = blk.at("resolved", default: none)
  if spec == none or spec.mode == "empty" {
    return none
  }

  let ha = to-h-align(blk.at("align", default: "center"))
  let caption = blk.at("caption", default: "").trim()

  block(width: 100%, below: 0pt)[
    #if spec.mode == "scannable" [
      #align(ha)[
        #block(above: 0pt, below: 0pt)[
          #box(
            fill: white,
            inset: spec.quietPt * 1pt,
            stroke: (paint: fg-muted, thickness: 0.35pt * sw),
          )[
            #box(
              width: spec.matrixPt * 1pt,
              height: spec.matrixPt * 1pt,
            )[
              #for r in spec.rects [
                #place(
                  top + left,
                  dx: r.x * spec.unitPt * 1pt,
                  dy: r.y * spec.unitPt * 1pt,
                  rect(
                    width: r.w * spec.unitPt * 1pt,
                    height: spec.unitPt * 1pt,
                    fill: ink-black,
                    stroke: none,
                  ),
                )
              ]
            ]
          ]
        ]
        #if caption != "" [
          #block(above: 3.5pt * s, below: 0pt)[
            #text(font: serif-fonts, size: 6.4pt * ts, fill: fg-secondary)[#caption]
          ]
        ]
      ]
    ] else [
      #align(ha)[
        #block(width: 100%, below: 0pt)[
          #box(
            width: 100%,
            fill: white,
            stroke: (paint: ink-muted, thickness: 0.65pt * sw, dash: "dashed"),
            inset: (x: 8pt * s, y: 4.5pt * s),
          )[
            #text(font: mono-fonts, size: 6.0pt * ts, weight: "bold", tracking: 0.08em, fill: ink-black)[
              QR CODE · 格式未完成
            ]\
            #v(1.5pt * s)
            #text(font: sans-fonts, size: 6.0pt * ts, fill: ink-secondary)[
              #spec.errorMessage
            ]
          ]
        ]
      ]
    ]
  ]
}

#let render-unknown-block(blk) = {
  block(
    width: 100%,
    below: 0pt,
    stroke: (paint: fg-muted, thickness: 0.45pt * sw, dash: (2pt * s, 2pt * s)),
    inset: (x: 6pt * s, y: 4pt * s),
  )[
    #align(center)[
      #text(font: mono-fonts, size: 6.0pt * ts, tracking: 0.08em, fill: fg-muted)[
        UNSUPPORTED BLOCK · #upper(str(blk.type))
      ]
    ]
  ]
}

// ── 過濾可見積木 ──
#let is-visible-block(blk) = {
  if blk.type == "text" {
    blk.content.trim() != ""
  } else if blk.type == "list" {
    blk.items.any(it => it.text.trim() != "")
  } else if blk.type == "datetime" {
    blk.isoDate.trim() != ""
  } else if blk.type == "image" {
    let resolved = blk.at("resolved", default: none)
    let status = if resolved != none { resolved.at("status", default: "empty") } else { "empty" }
    status != "empty"
  } else if blk.type == "callout" {
    blk.at("label", default: "").trim() != "" or blk.at("content", default: "").trim() != ""
  } else if blk.type == "kv" {
    blk.at("items", default: ()).any(it => it.at("key", default: "").trim() != "" or it.at("value", default: "").trim() != "")
  } else if blk.type == "barcode" {
    let resolved = blk.at("resolved", default: none)
    resolved != none and resolved.mode != "none"
  } else if blk.type == "qrcode" {
    let resolved = blk.at("resolved", default: none)
    resolved != none and resolved.mode != "empty"
  } else {
    true
  }
}

#let visible-blocks = blocks.filter(is-visible-block)
#let has-flex-spacer = visible-blocks.any(b => b.type == "spacer" and b.at("mode", default: "fixed") == "flex")
#let header-active = bar-has-content(page-cfg.header)
#let footer-active = bar-has-content(page-cfg.footer)

// ── 頂部頁首槽 ──
#if header-active [
  #block(width: 100%, below: 0pt)[
    #set par(spacing: 0pt)
    #render-bar-row(page-cfg.header)
    #if page-cfg.header.divider [
      #v(4.5pt * s)
      #line(length: 100%, stroke: (paint: fg-black, thickness: 0.7pt * sw))
    ]
  ]
  #v(8pt * s)
]

// ── 垂直對齊上方推開空間 ──
#if v-align == "middle" or v-align == "bottom" [
  #v(1fr)
]

// ── 主積木堆疊區 ──
#for (idx, blk) in visible-blocks.enumerate() [
  #if blk.type == "text" {
    render-text-block(blk)
  } else if blk.type == "divider" {
    render-divider-block(blk)
  } else if blk.type == "spacer" {
    render-spacer-block(blk)
  } else if blk.type == "list" {
    render-list-block(blk)
  } else if blk.type == "datetime" {
    render-datetime-block(blk)
  } else if blk.type == "image" {
    render-image-block(blk)
  } else if blk.type == "callout" {
    render-callout-block(blk)
  } else if blk.type == "kv" {
    render-kv-block(blk)
  } else if blk.type == "barcode" {
    render-barcode-block(blk)
  } else if blk.type == "qrcode" {
    render-qrcode-block(blk)
  } else {
    render-unknown-block(blk)
  }

  #if idx < visible-blocks.len() - 1 {
    let next-blk = visible-blocks.at(idx + 1)
    if blk.type != "spacer" and next-blk.type != "spacer" {
      v(6.5pt * s)
    }
  }
]

// ── 垂直對齊下方推開空間 ──
#if v-align == "middle" [
  #v(1fr)
] else if v-align == "top" and footer-active and not has-flex-spacer [
  #v(1fr)
]

// ── 底部頁尾槽 ──
#if footer-active [
  #v(8pt * s)
  #block(width: 100%, below: 0pt)[
    #set par(spacing: 0pt)
    #if page-cfg.footer.divider [
      #line(length: 100%, stroke: (paint: fg-black, thickness: 0.7pt * sw))
      #v(4.5pt * s)
    ]
    #render-bar-row(page-cfg.footer)
  ]
]
