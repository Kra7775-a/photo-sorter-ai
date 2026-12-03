# Landing content — design (2026-12-03)

## Intent

The editorial redesign gave the landing a real product screenshot and a quiet type system, but the
page still ends after three feature cards, four steps and the privacy statement. Fill it with
information that is true and specific to this product, without importing React component libraries
or adding visual noise.

## Goals

- Explain what the sorted ZIP actually contains and what happens to uncertain photos.
- Show a second real screen (`/review`) so visitors see the workflow, not just markup.
- Answer the few questions the product already has firm answers for.

## Non-goals

- No Magic UI / Aceternity components, no React/Framer Motion dependencies.
- No invented customers, testimonials, statistics or pricing.
- No new palette, typeface, motion system or hero change.

## Constraints

- Use the approved editorial tokens, Fraunces headings, IBM Plex Sans body/UI. No third font
  family for code samples — render the CSV/tree sample in the UI font with hairline separators.
- No caption under images; one CTA per section at most.
- One section per screen at 1440x900; equal container edges; 8px spacing scale.
- English copy, active voice, sentence case, no hype or all-caps eyebrows.
- All facts must come from the implemented ZIP contract, review workflow or PWA behavior.

## Sections to add

1. **Inside a sorted ZIP.** A real folder tree (`people/`, `review/`, `report.csv`) plus the exact
   report header `source,archived_name,category,score,margin,candidate,runner_up,status,error`,
   with short prose: categories become folders, duplicate names get a suffix, HEIC/TIFF and
   decode errors are listed in the report. Told as a sequence only if it reads as one; otherwise
   use hairline-separated facts, not numbered markers.
2. **Review instead of guessing.** A real screenshot of `/review` captured from the redesigned app
   with one seeded unresolved item. Prose: uncertain photos are grouped by similarity, a category
   can be applied to a whole cluster, and Save & rebuild rewrites the ZIP without re-running the
   model. No caption under the screenshot.
3. **Works without a server.** Three quiet facts: the model runs in a Web Worker, photos never
   leave the device, sync is opt-in and carries only metadata. Then a `<details>` FAQ with four
   questions that have implemented answers: why English labels, what happens on the first run
   (~145 MB download), which files are skipped, and whether an account is required.

## Builder's calls

Exact placement relative to the existing "How it works" section (recommended: new sections after
it, privacy statement stays last) and whether the ZIP sample is a `<pre>`-like block or a list
(recommended: a bordered block in the UI font, no mono).
