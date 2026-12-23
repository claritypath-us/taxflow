# TAXFLOW

By [ClarityPath](https://claritypath.us). Live at **claritypath.us/taxflow**.

One private tax profile that drives three optimizers. **Not a tax-filing app.**

| Tab | What it optimizes | Replaces |
|---|---|---|
| Tax profile | Household, income, accounts, deductions, health coverage, assumptions. Multiple saved profiles. | the inputs of all three apps |
| Tax returns | This year's tax: opportunities, what-ifs, state comparison | `tax-talaivaa` |
| Social Security | Heat-map grid of claim ages for you and a spouse (working or not), red where you lose the most to green for best, and the savings upside of claiming early | — |
| Roth conversions | What-if sliders linking conversions, income, health premiums, IRMAA, RMDs and lifespan; multi-year plan; stress test against random markets | `roth-talaivaa` |

Built for all taxpayers, with extra coverage for high-net-worth and retired HNW households
(taxable-account yield drag, NIIT, 0% gain harvesting, QCDs,
DAF bunching, basis step-up, estate exposure, state retirement-income exclusions).

## Reading the results

- **Social Security grid.** Each box is the expected total you and your heirs are left with, in today's dollars,
  compared with the best (★) choice. `−$73k` means about $73,000 less. The total is savings plus Social Security
  collected, after spending and taxes, averaged over how long each person might live. Red loses the most, green is best.
- **Roth what-if.** Every result compares your sliders with not converting, in today's dollars, after the tax due on
  whatever is left in pre-tax accounts. "Ahead from age" is the age from which converting stays ahead. Pre-tax and Roth
  money grow at the same rate here, so the result shows the effect of tax and premiums alone.
  The table under the result splits it into causes; each effect includes the growth that money would have earned.
  "My spouse lives until I am" shows what filing as single does to both sides of the comparison.
- **Roth stress test.** Replays the plan through many random markets. The baseline is the same plan with no
  conversions, run against the same market returns. The results are flagged when the plan or market
  assumptions change after a run.

## Health premiums before Medicare

TAXFLOW never guesses a marketplace (ACA) premium. Pick one source:

- **Georgia lookup.** Choose a county (and ZIP code where insurers cover only part of it) and a plan. Prices are the files
  [Georgia Access publishes](https://georgiaaccess.gov/public-use-files/), packed into the app, so nothing is sent anywhere.
  The subsidy follows the federal rules for each year, and prices rise with age.
- **Typed numbers** (any state). Income, premium at that income, the income where the subsidy ends, and the full price.

Above the income limit you pay full price. With neither source, premiums are left out.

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
npm run rates      # rebuild public/aca/ga.json from the published price files (yearly)
npm run build      # dist/ (base = /taxflow/)
npm run deploy     # build + gh-pages
```

## Layout

```
src/lib/
  tax-core/        single-year tax interpreter + rule types (YAML-driven)
  sim/             multi-year Roth simulator, RMD, IRMAA, Monte Carlo
  profile/         TaxProfile model, adapters, IndexedDB layer
  analysis/        one-year analysis, what-ifs, state compare, insights
  stores/          profiles (autosaved), rules, derived Roth stores
  components/      profile/ tabs/ roth/ tax/ ss/ viz/ common/
public/tax-configs/tax-{2024,2025,2026}.yml    tax rules, edit and redeploy
```

Data-driven rules: update the YAML for new tax law; no code change needed for brackets, deductions,
state rates or state retirement exclusions. See `docs/AUDIT.md` for the audit of the predecessor apps
and the known modeling limits.
