---
name: Patiamor
description: Dogs and cats that need a home near you, each a portrait on a painted Dominican street, with everything around them in white paper, ink and plain words.
colors:
  sky: "#e3f1f4"
  sky-tint: "#eef7f9"
  hill-far: "#d2eacf"
  paper: "#ffffff"
  ink: "#1d2340"
  ink-lift: "#2b335a"
  ink-2: "#4a5275"
  rule: "rgba(29, 35, 64, 0.12)"
  rule-strong: "rgba(29, 35, 64, 0.28)"
  disabled: "#d5d8e2"
  hibiscus: "#c8285f"
  hibiscus-press: "#a81f4f"
  hoja: "#1e7f49"
  hoja-deep: "#145c35"
  mango: "#f2a21b"
  mango-tint: "#fdf0d3"
  anil: "#2d4fc9"
  turquesa: "#3fc1c0"
  toast-link: "#ffd27a"
  scrim: "rgba(29, 35, 64, 0.55)"
  casa-mango: "#f8deb0"
  casa-turquesa: "#c4e9e6"
  casa-anil: "#cfd8f6"
  casa-rosa: "#f6d0d6"
  casa-hoja: "#d4ebc8"
typography:
  title-page:
    fontFamily: "Shrikhand, 'Atkinson Hyperlegible Next Variable', serif"
    fontSize: "clamp(2.1rem, 8vw, 2.9rem)"
    fontWeight: 400
    lineHeight: 1.05
  title-long:
    fontFamily: "Shrikhand, 'Atkinson Hyperlegible Next Variable', serif"
    fontSize: "clamp(1.75rem, 6.8vw, 2.4rem)"
    fontWeight: 400
    lineHeight: 1.15
  title:
    fontFamily: "Shrikhand, 'Atkinson Hyperlegible Next Variable', serif"
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.1
  title-s:
    fontFamily: "Shrikhand, 'Atkinson Hyperlegible Next Variable', serif"
    fontSize: "1.3rem"
    fontWeight: 400
    lineHeight: 1.15
  text-lead:
    fontFamily: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
    fontSize: "1.1rem"
    fontWeight: 400
    lineHeight: 1.5
  body:
    fontFamily: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  button:
    fontFamily: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 800
    lineHeight: 1.1
  text-s:
    fontFamily: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
    fontSize: "0.94rem"
    fontWeight: 400
    lineHeight: 1.5
  text-xs:
    fontFamily: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
    fontSize: "0.84rem"
    fontWeight: 600
    lineHeight: 1.4
  text-caps:
    fontFamily: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
    fontSize: "0.72rem"
    fontWeight: 800
    letterSpacing: "0.09em"
rounded:
  s: "8px"
  m: "12px"
  l: "16px"
  pill: "999px"
spacing:
  answer-gap: "8px"
  list-gap: "12px"
  page-gap: "18px"
  card: "20px"
  gutter: "20px"
  gutter-wide: "28px"
components:
  button-primary:
    backgroundColor: "{colors.hibiscus}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "52px"
  button-primary-hover:
    backgroundColor: "{colors.hibiscus-press}"
  button-primary-disabled:
    backgroundColor: "{colors.disabled}"
    textColor: "{colors.ink-2}"
  button-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "52px"
  button-outline-hover:
    backgroundColor: "{colors.sky-tint}"
  button-ghost:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    padding: "0 12px"
    height: "52px"
  button-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "52px"
  button-ink-hover:
    backgroundColor: "{colors.ink-lift}"
  button-danger:
    textColor: "{colors.hibiscus-press}"
  button-danger-hover:
    backgroundColor: "{colors.mango-tint}"
  button-small:
    typography: "{typography.text-s}"
    padding: "0 16px"
    height: "44px"
  text-button:
    textColor: "{colors.anil}"
    padding: "6px 2px"
  icon-button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "44px"
  filter-chip:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.text-s}"
    rounded: "{rounded.m}"
    padding: "0 6px"
    height: "44px"
  filter-chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  answer:
    textColor: "{colors.ink}"
    rounded: "{rounded.m}"
    padding: "6px 12px"
    height: "48px"
  answer-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  list-tab:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "44px"
  list-tab-open:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.l}"
    padding: "{spacing.card}"
  note-know:
    backgroundColor: "{colors.sky-tint}"
    rounded: "{rounded.m}"
    padding: "12px 16px"
  note-mind:
    backgroundColor: "{colors.mango-tint}"
    rounded: "{rounded.m}"
    padding: "12px 16px"
  menu-row:
    textColor: "{colors.ink}"
    padding: "10px 14px 10px 20px"
    height: "52px"
  status-chip:
    backgroundColor: "{colors.sky-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.text-xs}"
    rounded: "{rounded.pill}"
    padding: "4px 11px 4px 9px"
  status-chip-waiting:
    backgroundColor: "{colors.mango-tint}"
  status-chip-good:
    backgroundColor: "{colors.hill-far}"
    textColor: "{colors.hoja-deep}"
  status-chip-over:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
  count:
    backgroundColor: "{colors.sky-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.text-caps}"
    rounded: "{rounded.pill}"
    height: "22px"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.text-lead}"
    rounded: "{rounded.m}"
    padding: "0 16px"
    height: "52px"
  sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.l}"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.m}"
    padding: "12px 16px"
  tab-bar:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
    typography: "{typography.text-xs}"
    height: "64px"
  tab-bar-open:
    textColor: "{colors.ink}"
---

# Design System: Patiamor

<!-- impeccable:design-map -->
Name: Patiamor
Colors: primary: hibiscus #c8285f; secondary: hoja #1e7f49; neutral: sky #e3f1f4; primary: hibiscus-press #a81f4f; secondary: hoja-deep #145c35; secondary: mango #f2a21b; secondary: mango-tint #fdf0d3 (+18 more in the sidecar)
Fonts: Shrikhand (title-page, title-long, title, title-s); Atkinson Hyperlegible Next Variable (text-lead, body, button, text-s, text-xs, text-caps)
Type sizes: title-page clamp(2.1rem, 8vw, 2.9rem), title-long clamp(1.75rem, 6.8vw, 2.4rem), title 1.5rem, title-s 1.3rem, text-lead 1.1rem, body 1rem, button 1rem, text-s 0.94rem, text-xs 0.84rem (+1 more in the frontmatter)
Spacing: answer-gap 8px, list-gap 12px, page-gap 18px, card 20px, gutter 20px, gutter-wide 28px
Radius: s 8px, m 12px, l 16px, pill 999px
North Star: "Cuadro de Mercado"
Rules:
- The One Pink Rule. Hibiscus fills the one main action of a screen and nothing else: no headings, badges, statuses, errors or illustrations.
- The Paint Belongs To The Animal Rule. Each animal keeps its frame pair everywhere: portrait, thumbnail, radar, slot, window in "Tu casa".
- The Light Ground Rule. Photos sit on sky, paper or paint, never on near-black, so black dogs and cats can be seen.
- The Never Color Alone Rule. Every state has a shape and a word besides its colour.
- The Quiet Ground Rule. Painted bands and motifs (paws, bones, yarn, fish) live on the deck only.
- The Painted Title Rule. Shrikhand is for names, titles and big numbers, at 1.3rem or more and weight 400.
- The Counted Figures Rule. Numbers people compare (km, ages, counts) use tabular figures.
- (+4 more)
Elevation:
- Soft: 0 10px 24px -18px rgba(29,35,64,.45)
- Canvas: drop-shadow(0 18px 18px rgba(29,35,64,.28)) drop-shadow(0 3px 4px rgba(29,35,64,.22))
- Sheet: 0 -20px 40px -20px rgba(29,35,64,.4)
- Bar: 0 -12px 24px -20px rgba(29,35,64,.5)
- Toast: 0 16px 30px -18px rgba(29,35,64,.8)
Don't:
- Don't use an X against a heart, red against green, or any other dating-app sign.
- Don't put painted scenery behind text, or a photo on a dark ground.
- Don't colour a status, an error or a heading with hibiscus or a strong paint.
- Don't put a card inside a card, or a coloured stripe down its side.
- Don't set buttons, labels or paragraphs in Shrikhand.
- Don't distort a photo or the painted street; crop them.
- Don't guess a fact about an animal, or hide that it's missing when it matters.
Components (21): Mark and wordmark, Buttons, Answers and filters, Counts and statuses, Fields, Sheets and toasts, Navigation, Portrait, Radar, Tu casa, From Instagram, Motion, Primary Button, Outline Button, Ghost Button, Filter Boxes, Answer Boxes, Status Chips, Notes, Menu Card, Tab Bar
Map: web/src/styles.css
Map: web/public/favicon.svg
Full: .impeccable/design-full.md (read a section when you need its detail)
