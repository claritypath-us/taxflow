# TAXFLOW

By [ClarityPath](https://claritypath.us). Live at **claritypath.us/taxflow**.

One private tax profile that drives four optimizers. **Not a tax-filing app.**

| Tab | What it optimizes | Replaces |
|---|---|---|
| Tax profile | Household, income, accounts, deductions, health insurance, assumptions. Multiple saved profiles. | the inputs of all three apps |
| Tax returns | This year's tax: opportunities, what-ifs, state comparison, ACA cliff | `tax-talaivaa` |
| Social Security | Claim age 62–70 for you and a spouse (working or not), against both life expectancies, survivor benefits, spending, markets, taxes and RMDs | — |
| Roth conversions | Multi-year conversion plan with RMD, IRMAA, ACA, Monte Carlo | `roth-talaivaa` |
| Portfolio | Efficient frontier with tax-drag adjusted returns | `ef-talaivaa` |

Built for all taxpayers, with extra coverage for high-net-worth and retired HNW households
(pre-Medicare private insurance, taxable-account yield drag, NIIT, 0% gain harvesting, QCDs,
DAF bunching, basis step-up, estate exposure, state retirement-income exclusions).

## Stack

Svelte 5 · Vite · TypeScript · Tailwind v4 · d3. Single-page app with hash routing, so it runs on
GitHub Pages with no server fallback. **Exception to the global React rule:** the three source apps
were Svelte and the owner asked to keep it (recorded in `AGENTS.md`).

## Install and data privacy

- Starts empty: no profile is pre-filled or auto-opened. Pick, create or import one each visit.
- Installable PWA (manifest + service worker): "Install app" in Chrome/Edge/Android, "Add to Home Screen" on iOS.
- Works offline after the first load.
- Profiles are stored **only in the browser's IndexedDB** on that device. Nothing is uploaded.
  The app requests persistent storage; use **Export** on the Tax profile tab to back up or move profiles.

## Develop

```zsh
npm install
npm run dev        # http://localhost:5173
npm test           # vitest: engine, adapters, IndexedDB
npm run check      # svelte-check
npm run build      # dist/ (base = /taxflow/)
npm run deploy     # build + gh-pages
```

## Layout

```
src/lib/
  tax-core/        single-year tax interpreter + rule types (YAML-driven)
  sim/             multi-year Roth simulator, RMD, IRMAA, ACA, Monte Carlo
  ef/              efficient-frontier math, holdings cache
  profile/         TaxProfile model, adapters, IndexedDB layer
  analysis/        one-year analysis, what-ifs, state compare, insights
  stores/          profiles (autosaved), rules, derived Roth stores
  components/      profile/ tabs/ roth/ tax/ ef/ viz/ common/
public/tax-configs/tax-{2024,2025,2026}.yml    tax rules, edit and redeploy
public/data/holdings_cache.yml                 expected return / vol / correlation per ticker
```

Data-driven rules: update the YAML for new tax law; no code change needed for brackets, deductions,
state rates or state retirement exclusions. See `docs/AUDIT.md` for the audit of the predecessor apps
and the known modeling limits.
