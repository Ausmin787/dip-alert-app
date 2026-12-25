# Dip Alert: "The deep end", design plan

Date 2026-12-25. The owner handed over the whole UI ("full creative freedom, I will just see the end result"), so there was no options round.
Replaces the Apple HIG / Stocks rebuild of 2026-10-31 (`apple-redesign-plan.md`).

## What was wrong, seen with a year of real prices

| Problem | Evidence |
|---|---|
| The home screen answered "what is the price?", not "am I about to get an alert?" | Five equal rows, a clone of Apple Stocks |
| One column of percentages measured two things | Nifty: distance below its high. Gold: today's move |
| The ladder put "Now" in the wrong place | Nifty at −4% was drawn between −16% and −15% |
| Red on a dip | A dip is what this person is waiting to buy. Red says loss |
| Alerts silently missing | Only the newest 100 were loaded. Real replay: 243 in a year, every Nifty buy already gone |
| "Deployed" disagreed with itself | Detail: level × amount (₹15,00,000). Alerts tab: sum of alerts sent. A drop through two levels sends one alert |
| "NSE open" on a holiday | Computed from hours alone. Seen on 25 December |

## The idea

Finance already calls the chart of falls from a high an **underwater chart**. So the app's instrument is a pool in cross-section.

- The **surface** is the all-time high.
- The **ball** is the price, at its real depth.
- The **floor** is the next alert. Touch it and WhatsApp goes out, and the floor drops one step.
- The **steps** down from the shallow end are the alerts already sent, on the day they were sent.
- Back within 0.5% of the surface, the floor rises to the first level again. That is the reset rule in `ath_logic.py`.

Nothing in it is decoration: every edge is a number the backend already holds. Daily-move assets use the same language, floating above or
below yesterday's close, with the alert limits as two shared lines.

## Samples

| Sample | Taken | Changed |
|---|---|---|
| Tide Guide (Mobbin) | One line over filled water, a dot for now, times on the curve | Tide height becomes depth below the high |
| Citymapper underground (Design Spells) | A flat, tone-on-tone cross-section you travel through | The ground is empty, so the floor can be read |
| Pool app (Design Spells) | Water that answers a touch | Dropped in the second pass, see below |
| Rivian, IKEA Home smart (Mobbin) | Large flat colour, one control per block | One colour field a screen, not a grid of blocks (Farm Bahi already has that) |
| Lightyear price alert (Mobbin) | The alert level drawn on the chart itself | The level is the floor |
| Numo, Nike Run Club history (Mobbin) | Big date, many entries under it, month totals | Moves share one date, dips get their own row |
| Monarch, Origin add holding (Mobbin) | Popular choices before a search box | Presets instead of asking for a Yahoo symbol first |

## Tokens

- **Water** runs from pale aqua to petrol, set by real depth, in flat steps. It is the only large colour.
- **Coral** means alert: the floor line, a limit that was passed, the unread badge. Nothing else.
- **Ink** is every button and selection. No blue buttons, no red and green prices: position and sign say up or down.
- Light is a pool by day, dark is the same pool lit at night. Follows the device, no switch.
- **Archivo** (OFL, variable weight and width). Wide and heavy for figures, like depth markers on a pool wall; normal width for words.

## Difference Test (against Hungry Anna "Anna's table")

Value: pale deck or night deck, against six flat day colours. Chroma: one water ramp plus coral. Type: wide signage grotesque, against a painted
script-like display. Archetype: one full-bleed instrument, against a pictured list. Motion: water and a ball under the finger. Ornament: none.
Instrument: the floor. Seven of seven differ.

## Kept from before

`spring.js`, the draggable sheet, the Liquid Glass tab bar (the owner asked for it, and it finally has something to bend), follow-device
appearance, all pricing rules in `lib.js`, and every accessibility preference.

## Second pass (2026-12-25), from the owner's feedback

> "Currently I see it, I have no idea what it does for." · "Provide some depth so that it can carry its meaning."

Type and hierarchy stayed; the owner had no issue with them. Three things changed.

**The pool is an object, not a chart.** The first version drew a year of prices across a flat blue section, so it read as a noisy chart with a
blue background. The price line and time axis are gone (they live in the detail view's chart). What is left is one solid pool, cut open: a step per
alert, a ball at today's depth, a coral floor for the next alert, each named where it is. The front cut stays flat and to scale, so perspective never bends a number.

**Daily moves are the same world.** One tank filled to the last close, a white pillar per asset, coral gauges above and below. A black-pistons-in-stone
version was built first and dropped: heavy, unrelated to the pool, and it made the tab bar hard to read as it passed over.

**The tab bar is built for speed.** Icons vanished on a right-to-left drag because a moving `clip-path` hole wasn't repainted. Now one copy of each
tab, transform and opacity only, and the release flight runs off the main thread.

| Sample | Taken | Changed |
|---|---|---|
| Forest, focus overview (Mobbin) | Data as one solid isometric object above the numbers | Cut open, because the depth is the data |
| Me+, water today (Mobbin) | Big figure over a filled water scene | No scenery: every edge is a level |
| Garmin, hydration (Mobbin) | The scale marked on the vessel itself | Marks sit on the steps |
| Anatomy, Hairline (skills) | Solids with one light and painter's order; hit areas at rest; one bright accent | Bold fills instead of hairlines, since the owner finds thin line art weak |

## Third pass (2026-12-25): daily moves become widgets

The owner liked the rest but found the tank of pillars "too complex", and suggested a widget or the Dynamic Island. This replaces the tank above.

- **Widgets won.** Market widgets on Mobbin (TradingView, Binance, Revolut, Yahoo Finance) give each asset a name, a move and a price, with no picture to decode.
- **The Dynamic Island didn't fit as a form**: it shows one ongoing thing (Life Reset's timer, Runna's run), and here four are equal. Its idea was kept: the shape changes with the state, so a tile turns coral when its alert is reached.
- One instrument a screen is enough. The pool is it.
