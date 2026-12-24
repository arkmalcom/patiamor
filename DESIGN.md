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

## Overview

**Creative North Star: "Cuadro de Mercado"**

Every animal is a portrait in an arched, hand-painted frame, like the naïf paintings sold on El Conde and in the Mercado Modelo, hung on a street of painted Dominican houses. The portrait is the show. Everything around it is white paper, night-blue ink and plain words, so the animal is always the most colourful thing on the screen.

There are two kinds of screen. The deck is the scene: one portrait and two buttons in front of the street, with nothing to scroll. Every other page is for reading and getting something done: one column of paper cards on plain sky, with the street closing the page after the last line.

People use it on a mid-range phone, often outdoors, and many of them are volunteers with no time to spare. So text is large and dark, buttons are big, and a screen asks for one thing at a time. It must never feel like a dating app (photo cards, a red X, a green heart) or like office software.

**Key Characteristics:**
- One portrait at a time, filling about two thirds of a phone screen.
- Four strong paints for the animals, one pink for the main action, ink for the rest.
- Shrikhand for names and titles; Atkinson Hyperlegible Next for everything you read or press.
- Pills do something, boxes hold an answer, cards are white paper with one soft shadow.
- What the app doesn't know it leaves out or marks "sin confirmar".

## Colors

A pale sky, night-blue ink, four flat paints and a single pink kept rare. All contrast figures are measured.

### Primary
- **Hibiscus** ({colors.hibiscus}): the main action on a screen, plus the "Quiero adoptar" stamp while a card is dragged and the text cursor. White on it is 5.35:1.
- **Hibiscus Press** ({colors.hibiscus-press}): its hover and pressed fill (white 7.06:1), and the words of an action that can't be undone.

### Secondary
The four paints. Large areas of them belong to the animals; elsewhere each has one small, fixed job.
- **Hoja** ({colors.hoja}): done and yes (seals, step numbers), the distance slider, the radar's edge. White on it is 5.02:1. **Hoja Deep** ({colors.hoja-deep}) writes good news: 8.04:1 on paper, 6.28:1 on hill-far.
- **Mango** ({colors.mango}): "you are here" (the open tab's bar, the check on a chosen filter, selected text). Ink on it is 7.29:1. **Mango Tint** ({colors.mango-tint}) is the ground for anything to mind. Ink on it is 13.6:1.
- **Añil** ({colors.anil}): the focus ring, links (6.83:1 on paper, 5.91:1 on sky) and a shelter's mark.
- **Turquesa** ({colors.turquesa}): the logo's tile. Ink on it is 7.02:1.

A frame is always one of four pairs:

| Pair | Band | Inner line and sticker | Words on the sticker |
|---|---|---|---|
| hoja | hoja | mango | ink |
| mango | mango | añil | white |
| anil | añil | turquesa | ink |
| turquesa | turquesa | hoja | white |

The five **wall tints** (casa-mango, casa-turquesa, casa-anil, casa-rosa, casa-hoja) paint the houses, the deck's background and "Tu casa". A trace of casa-anil marks the private half of a form.

### Neutral
- **Sky** ({colors.sky}): the page. **Sky Tint** ({colors.sky-tint}): notes, counts and gentle hovers.
- **Paper** ({colors.paper}): cards, buttons, bars and sheets.
- **Hill Far** ({colors.hill-far}): going well (statuses), the radar's reach, the "Antes de empezar" panel.
- **Ink** ({colors.ink}): text (13.28:1 on sky, 15.37:1 on paper), outlines and whatever is chosen. **Ink Lift** ({colors.ink-lift}) is its hover.
- **Ink 2** ({colors.ink-2}): quieter text, still 6.59:1 on sky and 7.62:1 on paper.
- **Rule** ({colors.rule}) divides; **Rule Strong** ({colors.rule-strong}) borders what can be pressed.
- **Disabled** ({colors.disabled}), **Toast Link** ({colors.toast-link}) and **Scrim** ({colors.scrim}, behind controls on a photo) each do only that.

### Named Rules
**The One Pink Rule.** Hibiscus fills the one main action of a screen and nothing else: no headings, badges, statuses, errors or illustrations. The cayena in the logo is the only exception. It stands out because it's alone, not because it's pink (docs/color-study.md).

**The Paint Belongs To The Animal Rule.** Each animal keeps its frame pair everywhere: portrait, thumbnail, radar, slot, window in "Tu casa". A status never takes a strong paint; it uses a tint.

**The Light Ground Rule.** Photos sit on sky, paper or paint, never on near-black, so black dogs and cats can be seen.

**The Never Color Alone Rule.** Every state has a shape and a word besides its colour. "Ahora no" and "Quiero adoptar" differ in word, icon, side and fill, never as red against green.

**The Quiet Ground Rule.** Painted bands and motifs (paws, bones, yarn, fish) live on the deck only. Nothing painted runs behind words people need to read.

## Typography

**Display Font:** Shrikhand (then Atkinson Hyperlegible Next, serif)
**Body Font:** Atkinson Hyperlegible Next (then system-ui, sans-serif)

**Character:** Shrikhand is the sign painter: fat, slanted and cheerful. Atkinson was drawn for people with low vision, and it holds up on a phone in the sun.

### Hierarchy
- **Page title** (Shrikhand, {typography.title-page.fontSize}): one per page. **Long title** ({typography.title-long.fontSize}) when it's a name or a sentence.
- **Title** (Shrikhand, 1.5rem): sections, sheets, names on cards. **Small title** (1.3rem): names in lists, blocks inside a section.
- **Lead** (1.1rem): the line under a title (ink-2, line height 1.5), an animal's story (1.65), what people type in a field.
- **Body** (1rem, 1.5) and **button** (1rem, 800).
- **Small** (0.94rem): secondary lines, filters. **Extra small** (0.84rem): dates, statuses, tab labels.
- **Caps** (0.72rem, 800, spaced): labels of facts and filter groups, and counts. Nothing longer than two words.

Three things size themselves: the name on a portrait (it grows with the frame), the radar's count (2.6rem) and the wordmark. Lines stop at 54ch and titles wrap balanced. The smallest text is a number on the radar, 10.5px.

### Named Rules
**The Painted Title Rule.** Shrikhand is for names, titles and big numbers, at 1.3rem or more and weight 400. Never body text, buttons or labels.

**The Counted Figures Rule.** Numbers people compare (km, ages, counts) use tabular figures.

## Layout

Phones first. The top bar, the page and the tab bar are the only regions.

- **Pages:** one column, 720px at most, 20px gutters, 18px between blocks. Each opens with a link back (when it has a parent), a page title and one lead sentence.
- **Deck:** 480px at most (500px on desktop), exactly one screen: species switch, portrait, two equal buttons.
- **Profile and help case:** the portrait, then one sheet of paper with everything to read, and a bar at the bottom with the main action.

| When | What changes |
|---|---|
| under 360px | the mark leaves the top bar; the name stays |
| 480px | species icons and "1 de 18 cerca de ti" appear |
| 560px | the place name joins the distance in the top bar |
| 720px | sheets become centred dialogs, 560px wide; paired lists sit in two columns |
| 1100px | navigation moves to the top bar; the deck gains filters (380px) and Mi lista (340px) at its sides; a profile splits in two columns (1180px at most) |
| up to 640px tall | buttons shrink to 46px |
| landscape, up to 620px tall | bars shrink to 48px; the switch and buttons move beside the card |
| card space wider than tall and under 512px tall | the portrait turns on its side |

Everything works at 320px without sideways scrolling, and safe areas pad every bar. Anything you tap is 44px or more, counting its hit area. A few small helpers are 32 to 40px: the radar's zoom, the arrows on a profile's photos, clearing a search, removing a photo while editing.

## Elevation & Depth

Paper rests just off a wall: soft, cool, ink-tinted shadows, never hard, and no glass or blur.

### Shadow Vocabulary
- **Soft** (`0 10px 24px -18px rgba(29,35,64,.45)`): every card, panel and floating button. **Lift** (`0 14px 26px -18px rgba(29,35,64,.55)`): a card you can open, on hover.
- **Canvas** (`drop-shadow(0 18px 18px rgba(29,35,64,.28)) drop-shadow(0 3px 4px rgba(29,35,64,.22))`): the portrait. It's a filter, so it follows the hand-cut edge.
- **Sheet** (`0 -20px 40px -20px rgba(29,35,64,.4)`), over ink at 50%.
- **Bar** (`0 -12px 24px -20px rgba(29,35,64,.5)`): the action bar on a profile.
- **Toast** (`0 16px 30px -18px rgba(29,35,64,.8)`).

### Named Rules
**The Flat Paint Rule.** Painted things (sky, houses, frame bands) are flat fills: no gradients, no shading, no shadow of their own. Only objects cast shadows.

## Shapes

**The Pills Act, Boxes Answer Rule.** A full pill does something or takes you somewhere. A box with 12px corners holds an answer: a filter, an option, a field, a note. A card or sheet has 16px corners. Small parts have 8px.

**Painted things** follow their own geometry. The frame and its photo end in an exact semicircle, like the street's colonial doors, and the frame's edge is cut slightly unevenly by a mask. The sticker (10px corners) sits 1.2° askew, with a 3px white edge and one corner peeling. Thumbnails, the empty frame and "Tu casa" repeat the arch.

Borders are 1.5px rule-strong on anything idle and pressable, 2px ink on an outline button. An empty place is dashed.

## Components

**The Declared Once Rule.** Cards, notes, counts, statuses and page heads are each styled in one place in `web/src/styles.css`. A new screen joins the list; it doesn't restyle them.

### Mark and wordmark
A street dog with a cayena behind its ear. Icons put it on a turquesa tile, which leaves the flower as the only pink. In the top bar it stands without the tile, 1.3 times as tall as the word "Patiamor" in Shrikhand beside it. The flower always keeps its white edge. The drawing is `web/public/favicon.svg`; every icon is made from it.

### Buttons
Big, round, and named after what they do.
- **Primary:** hibiscus, one per screen. **Outline:** the other choice beside it. **Ink:** the main action of a side task, like sending a sign-in code or confirming that an animal comes down. **Ghost:** underlined words for the least of three choices.
- **Small** (44px) inside cards. **Danger** only changes the words' colour; the way out stays the easier button.
- **Text button:** añil and underlined, for a small help inside a form.
- Press scales to .97. Focus is always a 3px añil ring, 3px away. A disabled button says how much is left ("Faltan 2 por completar").

### Answers and filters
Equal boxes in a grid; the chosen one fills with ink.
- **Filters** show a mango check on the box's corner, so choosing never moves the layout. **Answers** (48px) sit in two columns, or in one when they are sentences.
- **Species switch:** a paper pill with an ink thumb that slides.
- **List tabs:** one row that scrolls, never wraps; the open one is ink. A second row under it is outlined and lighter.

### Counts and statuses
A number is a 22px pill. A status is an icon and a word on one of four grounds:

| Ground | Meaning | Examples |
|---|---|---|
| sky tint, outlined | nothing to do | En revisión, Sin reclamar |
| mango tint | somebody has to act | Necesita cambios, En proceso |
| hill-far, hoja-deep words | going well | Verificado, Visita acordada |
| paper, outlined | over, or came from elsewhere | Retirado, De Instagram |

### Cards, notes and menus
White paper for things, tinted boxes for remarks.
- **Card:** 16px corners, soft shadow, 16 to 20px inside. Cards never nest; inside one, use a hairline or a note.
- **Note:** sky tint for something to know, mango tint for something to mind. Errors are mango notes in bold with an icon, never red.
- **Menu:** one card of rows for places to go: icon, bold line, quiet line, count, chevron.
- **Row actions:** what can be done to one item, as underlined words under a hairline, so long lists stay calm.

### Fields
A bold label above, a 52px box, a short hint below. The search field is the one pill. Consent is a full sentence beside a 22px box on sky tint, naming what is shared and with whom. The distance slider has a 30px thumb and fills in hoja.

### Sheets and toasts
A sheet rises from the bottom on phones and is a centred dialog from 720px, with its buttons fixed under a hairline. A toast is ink, says one thing, and can offer one way back.

### Navigation
Five tabs: Adoptar, Rescate, Buscar, Mi lista, Cuenta. The open one is ink under a mango bar. Mi lista shows three small frames that fill with each animal's paint; Cuenta shows the person's initial once they sign in. From 1100px the same five are pills in the top bar.

### Portrait
The signature. An arched frame in the animal's pair, the photo, three badges (children, dogs, cats) with a seal for yes, no or unknown, a sticker with name, distance and shelter, and a strip of up to four facts.

**The Unknown Stays Unsaid Rule.** Only facts someone gave are drawn; the strip closes up around them. Where a gap matters, it says "sin confirmar". The app never fills one in.

### Radar
The person in the middle, shelters as little houses at their true bearing and distance, with their animals counted on the roof. Private listers are dots. What would overlap becomes a bubble with a number. The slider moves a hill-far disk edged in hoja. Tapping a house shows only that shelter, and a "Solo …" chip undoes it.

### Tu casa
Mi lista opens with a small facade. Each of the three requests is a window: open with the animal's photo, or shuttered while it's free.

### From Instagram
An animal read from a shelter's post looks like any other. A quiet line above its story says who posted it, when, and links to the post. A shelter nobody has claimed is marked "Sin reclamar", and its page says how it was made and how to claim it or leave.

### Motion
Things settle; nothing bounces. One curve, `cubic-bezier(.16,1,.3,1)`: about 160ms for hovers and presses, 260 for a page, 340 to 460 for things that travel (switch, sheet, photo, radar), 560 for the count. A skipped card leaves faster than it came (320ms). With reduced motion on, everything is instant.

## Do's and Don'ts

### Do:
- **Do** let the animal be the most colourful thing on every screen that has one.
- **Do** give each screen one hibiscus action, and make it the obvious next step.
- **Do** say in words what an icon or a colour says.
- **Do** write buttons as actions ("Copiar mensaje"), and say what happens next.
- **Do** use the sizes, corners and tints above. A new one needs a reason, written beside it.
- **Do** check at 320px, on its side, with a long name and with facts missing.

### Don't:
- **Don't** use an X against a heart, red against green, or any other dating-app sign.
- **Don't** put painted scenery behind text, or a photo on a dark ground.
- **Don't** colour a status, an error or a heading with hibiscus or a strong paint.
- **Don't** put a card inside a card, or a coloured stripe down its side.
- **Don't** set buttons, labels or paragraphs in Shrikhand.
- **Don't** distort a photo or the painted street; crop them.
- **Don't** guess a fact about an animal, or hide that it's missing when it matters.
