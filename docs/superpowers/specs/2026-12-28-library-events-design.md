# Library events — design (2026-12-28)

## Intent

The product goal is a phone gallery dump where a memory like “New Year 2023 where I sit with my
son” can be found directly. Today `/library` groups by calendar day and filters by year, camera,
people and meaning, but no single view ties a date range, place and people together as one event.

## Goals

- Group dated photos into deterministic, predictable events using EXIF timestamps and GPS only.
- Keep a New Year's Eve spanning midnight in one event.
- Let people chips, year, camera and semantic search narrow the events, not split them.
- Stay local-first: no uploads, no new models, no IndexedDB schema change, zero guest `/api` traffic.

## Non-goals

- Event names from AI captions or embeddings; automatic holiday/holiday-name detection.
- Persisting or editing events; sharing event data.
- Map rendering or reverse geocoding.

## Approaches

| Approach | Trade-off |
| --- | --- |
| Calendar / month navigation plus a GPS filter | Still requires assembling one evening by hand from several days. |
| Clustering photo embeddings (MobileCLIP) | Unpredictable boundaries and ignores exact EXIF dates available in phone dumps. |
| **Time gaps + GPS distance** (chosen) | Deterministic, cheap, works offline with existing metadata; people and search act as filters inside the event. |

## Behavior

- `src/lib/library/events.ts` exposes `EVENT_GAP_MS = 6 * 60 * 60 * 1000`,
  `EVENT_DISTANCE_KM = 5`, `LibraryEvent` and `groupByEvent(records)`.
- Records without a finite `takenAt` are excluded from events (they stay in the existing
  `Undated` day group when Days view is active). Dated records are sorted by `takenAt`, ties by `id`.
- A new event starts when the gap from the previous photo in the current event is at least
  6 hours, or when the previous photo with GPS and the current photo with GPS are more than
  5 km apart (haversine). A missing GPS on one side never splits an event by itself.
- Each event has a stable key derived from its first photo id, a `start` and `end` timestamp,
  and an English label: a single date (`December 31, 2023`) or a range across days
  (`Dec 31, 2023 – Jan 1, 2024`). Events render newest first, preserving input order within an event.
- `/library` gains an **Events** toggle beside **Duplicates** and **People**, mutually exclusive
  with Duplicates. It computes events from the currently visible set (after year, camera,
  people and semantic filters). Each event card shows its label, photo count and named people
  present in the event; opening a card narrows the grid to that event's photos, with a button
  back to all events. Toggling Events off restores the existing day timeline.
- No changes to the model, ZIP contract, database version, face stores or server.

## Review Focus

- Midnight crossing (Dec 31 23:00 → Jan 1 02:00) stays one event.
- A 6-hour gap splits; 5 hours 59 minutes does not.
- Two GPS points over 5 km apart split; a photo without GPS does not split by distance.
- Year / camera / people filters narrow events without splitting one evening.
- Undated photos never produce a bogus event or NaN label.
