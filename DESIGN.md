---
name: Shop Year
description: A maker's year of parcels, laid down as course lines on a nautical sea chart, every course starting at Whitstable.
colors:
  chart-magenta: "#c2185b"
  chart-magenta-deep: "#9c1149"
  chart-ink: "#151515"
  ink-soft: "#3d3a33"
  chart-paper: "#f7f8f4"
  shallow-water: "#bcd8e8"
  shallow-water-far: "#dde9ee"
  buff-land: "#e6cf8f"
  water-lettering: "#4f6b7a"
  graticule: "rgba(21, 21, 21, 0.12)"
  hairline-faint: "rgba(21, 21, 21, 0.2)"
  action-text: "#ffffff"
typography:
  display:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "clamp(2.75rem, 6vw, 5.25rem)"
    fontWeight: 700
    lineHeight: 0.95
    letterSpacing: "-0.025em"
    fontFeature: "lnum, tnum"
  headline:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "clamp(2rem, 4vw, 3rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "clamp(1.15rem, 1.7vw, 1.4rem)"
    fontWeight: 400
    lineHeight: 1.3
  body:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.55
    fontFeature: "lnum"
  label:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "0.85rem"
    fontWeight: 600
    letterSpacing: "0.14em"
  chart-place:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "12px"
    fontWeight: 700
    letterSpacing: "0.12em"
  chart-water:
    fontFamily: "Spectral, Georgia, serif"
    fontSize: "13px"
    fontWeight: 400
    letterSpacing: "0.08em"
rounded:
  none: "0px"
spacing:
  cartouche-inset: "clamp(1.75rem, 3.5vw, 3.25rem)"
  page-gutter: "clamp(1.5rem, 5vw, 4rem)"
  section-top: "clamp(4rem, 9vw, 7rem)"
  measure: "72rem"
  rule-offset: "5px"
components:
  button-primary:
    backgroundColor: "{colors.chart-magenta}"
    textColor: "{colors.action-text}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "0.7rem 1.15rem 0.75rem"
  button-primary-hover:
    backgroundColor: "{colors.chart-magenta-deep}"
    textColor: "{colors.action-text}"
  button-text:
    backgroundColor: "transparent"
    textColor: "{colors.chart-ink}"
    padding: "0.4rem 0"
  button-text-hover:
    textColor: "{colors.chart-magenta}"
  cartouche:
    backgroundColor: "{colors.chart-paper}"
    textColor: "{colors.chart-ink}"
    rounded: "{rounded.none}"
    padding: "clamp(1.25rem, 2.4vw, 1.9rem) clamp(1.25rem, 2.6vw, 2.1rem)"
    width: "min(34rem, calc(100% - 3.5rem))"
  drop-zone:
    backgroundColor: "{colors.chart-paper}"
    textColor: "{colors.chart-magenta}"
    rounded: "{rounded.none}"
    height: "11rem"
  drop-zone-hover:
    backgroundColor: "{colors.shallow-water-far}"
  soundings-strip:
    backgroundColor: "{colors.shallow-water-far}"
    textColor: "{colors.chart-ink}"
---

# Design System: Shop Year

## Overview

**Creative North Star: "Harbour Chart"**

The whole product is a printed sea chart. Deep water is the paper itself, a pale blue band hugs every coast, land is a flat buff with a black hairline shore, and every parcel the maker posted is a magenta course line laid from Whitstable in date order. Lettering follows chart convention: roman capitals for places, italic for water and notes, small italic numerals for soundings and degrees. A neatline of alternating black and white degree bars frames the full-bleed chart, and its lettering changes as the camera moves.

The page is light, flat and ruled. Depth comes from paper colour, hairlines and double rules, never from shadow, blur or glow. One serif family (Spectral) carries everything, so the chart and the HTML read as one printed sheet. The system refuses the category default for "year in review": a dark night globe with glowing arcs and swipeable gradient slides.

Density is low on the chart and moderate below it. The chart owns the first viewport; the notes and the upload step sit beneath it on the same paper, in a single column no wider than 72rem.

**Key Characteristics:**
- Chart paper white, shallow-water blue, buff land, black ink, and one magenta.
- Magenta means "course" or "action". Nothing else on the page is magenta.
- Square corners everywhere; frames are drawn as double rules, as on a chart cartouche.
- Spectral only: roman caps for places, italic for water, notes and secondary lines, bold roman for the numbers that matter.
- Motion is the year playing: courses draw in date order, the camera eases out, the mileage counts up. Reduced motion shows the finished chart.

## Colors

A printed nautical palette: three paper and water tints, one land tint, black ink, and a single chart magenta.

### Primary
- **Chart Magenta** (#c2185b): every course line, course end ring, the compass rose, the primary action, the drop zone border and its heading, link text, selection and the focus ring. On a chart this is the colour of a laid course; here it is also the one thing to press.
- **Deep Chart Magenta** (#9c1149): hover state of the primary action and links, the primary action's 1px border, and error text.

### Neutral
- **Chart Ink** (#151515): all body and heading text, coastline hairlines, neatline bars, cartouche and inset rules, the Whitstable home-port dot, ledger and table rules.
- **Soft Ink** (#3d3a33): secondary text: the plotting log, method note, privacy line, next-step note, footer.
- **Chart Paper** (#f7f8f4): page background and deep water; also fills the cartouche, the inset and the halo stroked behind chart lettering.
- **Shallow Water** (#bcd8e8): the inner shallow-water band along every coast (10px at full scale), and the hairlines of the soundings strip.
- **Far Shallow Water** (#dde9ee): the outer, wider shallow band (22px at full scale), the soundings strip fill, and the drop zone hover fill.
- **Buff Land** (#e6cf8f): land fill on the chart and the inset. Never used in the HTML.
- **Water Lettering** (#4f6b7a): sea names on the chart ("NORTH ATLANTIC OCEAN", "The Channel", "North Sea"). Chart only.
- **Graticule** (rgba(21, 21, 21, 0.12)): the 10 degree (or 1 degree when zoomed) grid lines on the chart.
- **Faint Hairline** (rgba(21, 21, 21, 0.2)): row dividers inside data tables.
- **Action Text** (#ffffff): label colour on the magenta action only.

### Named Rules
**The One Course Colour Rule.** Magenta marks a course or an action and nothing else. No second accent, no magenta decoration, no magenta headings. Its scarcity is what makes the courses read.

**The Live Course Rule.** While the year plays, only the parcel being plotted is drawn at full weight (2.4px, full opacity); earlier courses sit at 1.1px and 55% opacity. When the year is finished, every course is committed at 1.6px, full opacity.

## Typography

**Display Font:** Spectral (with Georgia, serif), self-hosted, weights 400, 600, 700 in roman and italic.
**Body Font:** Spectral (same stack).

**Character:** A single bookish serif used the way a chart engraver uses one face: weight and slope do the work that a second family would do elsewhere. Numbers are lining throughout and tabular wherever they count or align.

### Hierarchy
- **Display** (700, clamp(2.75rem, 6vw, 5.25rem), line-height 0.95, -0.025em, tabular lining figures, no wrap): the mileage in the cartouche ("43,030 miles"). One per page.
- **Headline** (700, clamp(2rem, 4vw, 3rem), line-height 1.05, -0.015em): section headings below the chart.
- **Title** (italic 400, clamp(1.15rem, 1.7vw, 1.4rem), line-height 1.3): the sentence under the mileage, in the maker's voice.
- **Body** (400, 1.125rem, line-height 1.55): running text, held to 60 to 65ch. Ledger values step up to 1.2rem at 34ch.
- **Label** (600, 0.85rem, 0.14em, uppercase): ledger terms. Table headers and soundings month names use 0.8rem at 0.12em.
- **Chart place** (700 or 600, 12px, 0.12em, uppercase): place names on the canvas, with a 4px chart-paper halo.
- **Chart water** (italic 400, 13px, 0.08em; 15px at 0.32em when the name is all capitals): sea names, in Water Lettering.
- **Chart numerals** (italic 400, 11px): neatline degree lettering, with a 3.5px paper halo. Inset titles use italic 600, 13px.

### Named Rules
**The Chart Lettering Rule.** Places are roman capitals, water and notes are italic, soundings and degrees are small italic numerals. Secondary HTML lines (the title sentence, the method note, the drop zone sub-line, the replay control) follow the same convention and are set in italic.

## Layout

The first viewport is a full-bleed canvas chart (100svh, minimum 560px). The title cartouche is pinned bottom left, inset clamp(1.75rem, 3.5vw, 3.25rem) from the edges, at most 34rem wide. Once the camera opens past Britain, an inset plan of home waters sits bottom right (20% of the width, between 220 and 300px, 1.22 times as tall as wide). The camera keeps courses clear of the cartouche, and the compass rose is placed in open water clear of home, the cartouche and the inset.

Below the chart, sections share one column: max-width 72rem, side padding clamp(1.5rem, 5vw, 4rem), top padding clamp(4rem, 9vw, 7rem). The ledger is an auto-fit grid of minimum 16rem columns; the soundings strip is a fixed 12-column grid, one column per month.

At 760px and below, the chart becomes a roughly square band, clamp(320px, 96vw, 62svh), so no empty southern ocean pads it out, and the cartouche drops out of the chart to sit beneath it in normal flow, with 1.25rem side margins. The inset shrinks to 36% of the width. On a phone the ocean name breaks over lines (NORTH / ATLANTIC / OCEAN) rather than cross land, and the compass rose steps down in size before it gives up a spot. The rose keeps off every course line, and on phones the world is lifted until no parcel ends under the inset.

## Elevation & Depth

Flat. There are no shadows, blurs or glows anywhere in the system. Layering is shown the way a printed chart shows it: a panel that sits over the chart is filled with chart paper and framed by a double rule, so it reads as a printed box, not a floating card. On the canvas, lettering is lifted off the linework with a chart-paper halo stroke (4px for place names, 3.5px for degrees), which is a print convention, not a shadow.

### Named Rules
**The Double Rule.** A framed panel over the chart takes a heavy inner rule and a fine outer rule 5px outside it (cartouche: 2px border plus a 1px outline at 5px offset; inset: 2px inner rule plus a 1px outer rule at 5px). Use this, never a shadow, to separate a panel from the chart.

## Shapes

Square corners throughout (0px radius); no element in the system is rounded except the dots on the chart. Rules carry the structure: 2px ink rules open a ledger or table, 1px ink rules divide rows and close the footer, the neatline is a 9px band of alternating black and paper bars between two 1px ink rectangles, inset 10px from the canvas edge. Course ends are small paper-filled magenta rings (2.6px, 3px when finished, 4.5px while live). The home port is a solid 3.5px ink dot.

## Components

### Buttons
Printed and plain: a solid block of chart magenta, or an italic underlined line of text.
- **Shape:** square (0px).
- **Primary action:** chart magenta fill, white 600-weight text at 1.05rem with 0.01em tracking, 1px deep magenta border, padding 0.7rem 1.15rem 0.75rem. One per view.
- **Hover / Focus:** fill deepens to #9c1149 over 160ms (cubic-bezier(0.16, 1, 0.3, 1)). Focus is a 2px magenta outline at 3px offset, shared by every interactive element.
- **Text action (replay):** italic 400 1rem in chart ink, 1px underline at 0.2em offset, no fill or border; turns magenta on hover.

### Cartouche
The title block of the chart. Chart paper fill, the Double Rule, padding clamp(1.25rem, 2.4vw, 1.9rem) by clamp(1.25rem, 2.6vw, 2.1rem). Holds, in order: the display mileage, the italic title sentence, the plotting log in soft ink (tabular figures, reserved one line high so the block does not jump), then the actions row (0.75rem by 1.25rem gaps).

### Ledger
A definition list of the year's facts: 2px ink rule on top, 1px ink rule under each entry, uppercase tracked labels over 1.2rem values capped at 34ch. No cards, no fills.

### Soundings strip
Monthly parcel counts drawn as soundings: a Far Shallow Water band with Shallow Water hairlines top and bottom, twelve equal columns, each an italic tabular numeral (clamp(1.25rem, 2.6vw, 2rem)) over a small tracked month name.

### Drop zone
The file input for a visitor's own orders: 2px dashed magenta border, chart paper fill, minimum 11rem tall, centred bold magenta heading (1.35rem) over an italic soft-ink sub-line. Hover or drag-over fills it with Far Shallow Water over 200ms. The whole zone is the hit area.

### Data table
Tabular figures at 1rem; 2px ink rule above, uppercase tracked 0.8rem headers over a 1px ink rule, rows divided by Faint Hairline. Scrolls horizontally inside its wrapper on narrow screens.

### Workings and the question box
SQL is shown as evidence, never decoration: monospace 0.88rem/1.55 on Far Shallow Water with a Shallow Water hairline, scrolling sideways rather than wrapping, followed by its rows in the Data table. "How these were worked out" and "The query that answered it" are disclosure panels between a 2px ink rule and a 1px ink rule, with a bold 1.2rem summary and a magenta marker. The question box is one 1.2rem serif input with a square white field and a 1px ink border beside the primary Ask button (stacked on phones), example questions as magenta text links underneath, then the reply: the question in uppercase tracked small caps, the answer at clamp(1.35rem, 2.4vw, 1.75rem) capped at 40ch, and the query panel open below it.

### Harbour chart (signature)
The canvas chart drawn in `src/chart.ts`: paper sea, 10 degree graticule, two-band shallow water (22px far, 10px near, narrowing to 30% as the chart zooms out, islets dropped at ocean scale), buff land with a 0.7px ink coast, magenta great-circle courses bowed slightly on short coastal runs, a magenta compass rose (outer ring, inner ring at 82%, degree ticks every 10, four-point star with a solid north point), and the neatline. The year plays over 16 seconds; each course draws over 2.2 days of chart time; the camera eases to fit every delivered parcel over 1400ms with a quartic ease-out. The neatline's degree step (0.5 to 20 degrees) is re-chosen every frame so it re-letters as the camera moves.

## Do's and Don'ts

### Do:
- **Do** keep chart magenta (#c2185b) for courses, the compass rose, links, focus and the single primary action.
- **Do** frame any panel that sits over the chart with the Double Rule (2px inner, 1px outer at 5px) on a chart paper fill.
- **Do** set places in roman capitals with 0.12em tracking, and water, notes and secondary lines in Spectral italic.
- **Do** use tabular lining figures for any number that counts, ticks or aligns (mileage, log, soundings, tables).
- **Do** let the year play itself, and show the finished chart at once under prefers-reduced-motion.
- **Do** halo chart lettering with a chart paper stroke so it stays legible over courses and coast.

### Don't:
- **Don't** use shadows, glows, blurs or gradients; depth is paper, rule and halo only.
- **Don't** round corners on panels, buttons or fields.
- **Don't** add a second accent colour or use magenta decoratively.
- **Don't** set the chart on a dark ground or render it as a glowing night globe.
- **Don't** introduce a second type family.
- **Don't** draw buff land or water lettering colours in the HTML; they belong to the chart.
