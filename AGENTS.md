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
- Touch targets 44px minimum; breakpoints 375 / 768 / 1024.
- Roth viz components under `components/viz` read `scenarioStore`, which is derived from the active profile.
  Only the conversion strategy is written back.

## ClarityPath branding and conventions (all ClarityPath apps)

- Brand: logo in `claritypath/info/clarityPathLogo.png` (copied to `public/brand/`, emblem used for icons).
  Palette is the logo's sage (`#6a8878`) and mint (`#eefff6`); Tailwind's `teal-*` scale is remapped in `src/app.css`.
- The app name is always upper-case in UI, manifest and docs: **TAXFLOW**.
- Repos live under the `claritypath-us` GitHub org. Production path is `claritypath.us/taxflow`
  (Cloudflare route in `claritypath/cloudflare/routes.json`); `base: '/taxflow/'` serves both that and GitHub Pages.
- **No pre-filled personal data.** The app starts with no profile open; the user must pick, create or import one.
  Example profiles exist only in `src/lib/profile/fixtures.ts` for tests and must never be imported by app code.
