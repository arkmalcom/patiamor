---
version: 1
slug: "web-src-main-ts"
primary_target: "web/src/main.ts"
related_targets: ["web/index.html"]
---

# Surface: adopter app (Explorar, Radio y filtros, Perfil, Mi lista)

Scope: the adopter-facing mobile-first web app (wrapped later as a mobile app). Mode: **Operate**. On a computer Explorar has three columns; every other page is one centred column.

Audience/job: Dominican adults on phones, often outdoors in bright daylight or at home in the evening, browsing dogs and cats within a radius they set, and asking to adopt at most three at a time after reflection.

Constraints: Spanish (DR) copy; sample data must be labeled as samples; skip = "Ahora no" (dog returns later); there is no plain "save": each of the 3 slots is an adoption request to the shelter, sent after the reflection questions and signing in; a 4th offers the special request for several animals. An animal from an unclaimed shelter's Instagram takes no slot and needs no sign-in: people write to the shelter there, with a message ready to copy.

Memorable moment: the radius "radar". Animals sit as dots at their real distance and bearing, and moving the slider repaints the ring and rolls the count digit by digit.

## Direction contract

THESIS: Each pet is a portrait in a hand-painted naïf frame set against a painted street of Dominican colonial houses: adoption as coming home. Mi lista is "tu casa", three windows of one house. Refuses the Tinder stack of rounded photo cards with a red X and a green heart. (2026-10-13: leaves replaced by the street and the arched portrait; the bone/ball props, the shutter-window card and a paw plaque were tried and rejected.)

OWN-WORLD: Pale naïf-sky ground (#E3F1F4), night-blue ink (#1D2340). Each dog wears a hand-painted two-tone frame band from a flat gouache set (leaf green, mango, ultramarine, turquoise, flamboyán orange), arched on top like the street's doors, the name on a die-cut sticker slapped across it, and convivencia badges (child/dog/cat with check/cross/question) at the photo's corner, over a flat painted street of colonial houses (Zona Colonial parapets, Puerto Plata gingerbread). Hibiscus is the ONLY action color, and only on tappable things. Shrikhand (painted-title display) is used for dog names and headings; Atkinson Hyperlegible Next is used for everything else. Facts sit in a segmented strip with tabular figures. No gradients, no glass.

STORY: The visitor sees one real nearby dog at painting scale, sees exactly how far away it is, and understands that saving means a considered, limited choice.

FIRST VIEWPORT: Top bar with the wordmark and a radius chip ("Gazcue · 15 km"), plus a filters button. The framed photo takes about 68% of the height, with the name painted on the lower frame band in Shrikhand and km and sector beside it, and the fact strip under the frame. Thumb row: "Ahora no" (outline), "Ver perfil", and the hibiscus "Guardar" opening the reflection. Bottom nav shows Mi lista with 3 slot pips.

FORM: Cuadro de Mercado. Candidate 6 of 7 on the ordered list; seed key 39e6b52b. Raises: action-only color (warm consumer); segmented facts (boarding pass); digit-roll numbers (split-flap); next dog preloaded (vertical feed).

SIGNATURE INTERACTION & MOTION: The portrait swipes with drag physics and tilt; leftward reads "Ahora no", rightward lifts into the reflection sheet rather than saving. Radius radar repaint plus digit roll. Ease-out-expo, 240–420ms; reduced motion falls back to crossfades.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
