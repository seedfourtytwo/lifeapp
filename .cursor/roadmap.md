# Roadmap

Active plan for Life Dashboard. Intent only — do not scaffold protocol, DB, or UI until a chunk is in progress.

**North star:** phone-first Android, local SQLite, Habits + Counters as equals, Life Protocol kinds only when UX diverges, ambient features outside protocol, EN+FR together, ship small chunks.

**Protocol:** [protocol-plan.md](./protocol-plan.md) — trackers vs catalogs vs ambient; full backup vs granular export vs share packs. Keep features on that model.

**Native builds:** local Android SDK by default (`dev` + Metro; `prod` release APK for standalone). See `.cursor/rules/android-build-workflow.mdc`.

---

## Shipped (main)

| Area | Notes |
|------|--------|
| App shape | Five pages: **Today · Journal · Calendar · Review · More**. Dock shows icon + word; pages mount lazily. **Today** is one list mirroring the widget (Now · habits · counters · Todos · Done) with a single undo bar. More is the settings page, with Manage on top. |
| Habits / Counters | Check-off, timers, +/undo, drag-reorder, streaks (habit + counter target-hit) |
| Trackers | Create / edit / archive / delete; curated icons + identity marks on Home |
| Notes / journals | Per-tracker day notes + daily journals; mic dictation (on-device ASI only) |
| Calendar | Local events, recurrence, reminders, Home peek (ambient) |
| Weather | Home mood chip, forecast strip, fling physics (ambient); coarse location |
| Data | Full JSON backup; granular Clear data… |
| Nutrition | Food catalog standard (protocol catalog, not a kind) + day log. **Food** (this week's plate, catalogue search to add) and **Ingredients** manager (virtualised) are pushed screens, **hidden since Dec 2026** (the owner does not use them): nothing links to them until their two rows go back into `MoreScreen`. Data and backup are untouched. Mon–Sun distinct-plant count toward 30. Catalogue starts empty. |
| Todos | Open list on Today with due dates, drag-reorder; completed rows kept (never deleted) and browsable in Todo history. App data, not an `ElementKind`. |
| Review | Replaces Insights: Week / Month / Year completion rate with plain-sentence comparison, one tile per tracker (strength + day strip), tap through to tracker history (year heatmap, 90-day strength line, counter target-hit streak). |
| In-app confirm sheet | `confirm()` / `notify()` replace every stock `Alert`; works on web too. |
| Evening check-in | Switch + time in More → Reminders. |
| Privacy | No accounts/cloud; `allowBackup=false`; no Google speech / network dictation |
| i18n | EN + FR (Todos strings EN-only, served to FR via `fallbackLng`) |

App **1.5.0** (versionCode 24) · DB schema **v21** · Protocol **v1**.

---

## Next

Ordered for day-to-day work. Skip or reorder when a bug blocks use.

| # | Item | Notes |
|---|------|--------|
| 1 | **T2e** Sheet transitions + journal expand | Smooth open; journal vs notes IA |
| 2 | **T2f** Haptics / chime taste | After layouts settle |
| 3 | **Session Lock** | One media-session for habit timers; no duplicate lock-screen controls. Then decide lock-screen dictation/Done. Worktree: `feature/lock-screen-media-controls` |
| 4 | **Session Export** | Granular export/import by type (+ optional date range); plain journal/notes share as a preset |

### Nutrition — next steps

Catalog + weekly plant count shipped. In order:

1. **Fill the catalog** — ships empty by design. Add in-app via More → Ingredients (full form: group, season, per-100 nutrients, GI, portions, aliases, same-plant key), or in bulk by editing the seed file. Bulk entries go into `src/nutrition/seed/foods.json` a few at a time. Required per item: `slug`, `en`, `group`. Optional: `fr`, season months, per-100 nutrients (**EU carbs — fibre excluded**), glycemic index, portions, diversity key. Seeding is one-shot per slug, so edits and deletions survive. Field conventions: protocol-plan.
2. **Amounts** — nullable quantity column on `food_log`; the UNIQUE(food_id, date) row becomes a per-day total. `portions` is already on FoodItem to feed the picker.
3. **Intake maths / graphs** — only once amounts exist and the catalog has real nutrient values.
4. **Recipes** — compose catalog items; still a catalog, still not an `ElementKind`.

### Smaller leftovers

- Counter hold-+5/+10
- Note undo/redo
- Voice “Done” / formatting keywords (after Echo — Echo is shipped)
- Calendar: event-type UI, weekly BYDAY multi-select, native pickers
- Competitor pick (one session): skip day, heatmap, EMA, widgets — not mixed into UI polish

---

## Session briefs

### Session Export

Settings flow for export/import by data type (same spirit as Clear data…), optional date range, formats as needed (JSON backup + plain text/markdown for notes). Merge vs replace rules on import. Not Proton/cloud.

Align with [protocol-plan.md](./protocol-plan.md): **data slice** (events/notes/… ± range) vs later **share pack** (tracker templates ± catalogs, no events by default; toggles for taste fields e.g. timer sound). Same schemas — no parallel definition format.

### Session Lock

Diagnose media-session / lock-screen ownership → single session start/pause/done + unlock sync → then decide lock-screen dictation / habit Done.

---

## Parking lot

Vague or distant ideas live in [product-ideas.md](./product-ideas.md). Calendar Later list: [calendar-plan.md](./calendar-plan.md).

Do not start: idea inbox, to-dos, quotes, Proton backup, home widgets, CalDAV, new protocol kinds — until intentionally scheduled.
