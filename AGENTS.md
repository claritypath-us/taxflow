# TAXFLOW

Svelte 5 + Vite + TypeScript + Tailwind v4 SPA, hash routing, PWA, GitHub Pages (`base: '/taxflow/'`).

## Exceptions to the codebox defaults

- **Svelte, not React.** Chosen by the owner to match the apps this replaces
  (tax-talaivaa, roth-talaivaa, ef-talaivaa). Do not port to React.
- Hash routing is implemented in `src/lib/router.ts` (no react-router).

## Rules for changes

- One source of truth: `TaxProfile` (`src/lib/profile/types.ts`). Add new inputs there, then map them in
  `profile/adapters.ts`. Never add a second input model.
- User data stays in IndexedDB on the device. Do not add network calls that send profile data.
- Tax logic lives in `tax-core/interpreter.ts` and `sim/`; rules live in `public/tax-configs/*.yml`.
  Keep `npm test` and `npm run check` green.
- Never estimate marketplace/ACA premiums. They come from published Georgia prices (`public/aca/ga.json`, built by
  `npm run rates`) or numbers the user types. With neither, premiums are left out and the screen says so.
  Refresh prices and `sim/subsidyRules.ts` each fall; steps are at the top of `scripts/build-ga-rates.mjs`.
- What-if sliders (`sim/whatIf.ts`) are session-only overrides of the scenario, not a second input model.
  Only the conversion strategy is saved to the profile.
- Svelte `$derived` copies of store data are read-only. Write strategy edits back with a new object
  (`$activeProfile.plans.rothStrategy = {...}`), or the store never updates.
- Roth viz components under `components/viz` read `scenarioStore`, which is derived from the active profile.
  Only the conversion strategy is written back.

## ClarityPath specifics

ClarityPath-wide conventions (brand, palette, org, upper-case name, no pre-filled data)
are in `~/codebox/claritypath/AGENTS.md`. TAXFLOW's own details:

- Tailwind's `teal-*` scale is remapped to the ClarityPath palette in `src/app.css`.
- Production path is `claritypath.us/taxflow`; `base: '/taxflow/'` serves both that and GitHub Pages.
- Example profiles exist only in `src/lib/profile/fixtures.ts` for tests.
