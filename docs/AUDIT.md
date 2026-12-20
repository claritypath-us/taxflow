# Audit of tax-talaivaa, roth-talaivaa, ef-talaivaa (Dec 2026)

## Structure
| | tax-talaivaa | roth-talaivaa | ef-talaivaa |
|---|---|---|---|
| Framework | Svelte 4 + Vite | Svelte 4 + Vite | SvelteKit 2 + Svelte 5 |
| Styling | hand-written CSS | hand-written CSS | Tailwind 3 |
| Inputs | YAML "levers" (flat record) | `ScenarioInputs` in localStorage (`rta:profiles:v1`) | tickers + 3 numbers |
| Persistence | none | localStorage profiles | none |
| Tests | none | smoke scripts | none |

## Findings
1. **No shared profile.** Filing status and state sat at the bottom of one sidebar and were re-entered per app.
2. **Duplicated, already-drifted tax core.** roth-talaivaa's copy of the interpreter had the spouse senior-bonus fix; tax-talaivaa's did not.
   roth's rule YAMLs lacked 2026 and the CA/NJ/TX/FL states. Both said "mirror manually".
3. **Three different stacks / versions** for what is one product.
4. **Modeling gaps that mattered for HNW and early retirees** (all addressed in TAXFLOW unless noted):
   - RMDs started at 73 for everyone (a TODO in the code); anyone born 1960+ starts at 75. Fixed.
   - Social Security taxation ignored Roth conversions, interest, dividends and gains in provisional income,
     so conversions understated the "tax torpedo". Fixed.
   - Deductions larger than ordinary income did not shelter capital gains. Fixed.
   - MAGI equalled gross income (no above-the-line items, no tax-exempt interest). Fixed.
   - State tax taxed Social Security and offered no retirement-income exclusions (GA, IL, NY, NJ). Fixed.
   - No medical-expense deduction, HSA, 401(k) deferral or self-employed health insurance. Added.
   - Taxable-account interest and dividends were never taxed in the multi-year plan. Added (yield drag).
   - Pre-Medicare marketplace insurance and the ACA subsidy cliff were absent. Added, then removed again (Dec 2026): real premiums are too personal to estimate and the numbers risked misleading users.
   - NIIT excluded short-term gains. Fixed.
5. **ef-talaivaa** is a standalone frontier tool; it had no notion of account type or tax drag. The frontier tool was carried into TAXFLOW and later removed to keep the app to tax strategy.
6. **Not carried over:** Sankey / budget pie views from tax-talaivaa (components are in `components/tax/` but not wired), per-lever slider UI (replaced by the profile + what-if sliders).

## Known limits in TAXFLOW (planning-grade, not filing-grade)
- State tax starts from federal taxable income less exclusions; state-specific deductions/credits are not modeled. NJ exclusion is approximated.
- No AMT computation (warning only), QBI deduction, self-employment tax in totals, credits other than child tax credit, or Medicaid.
- Marketplace/ACA premiums, subsidies and the self-employed health insurance deduction are not modeled.
- Social Security: whole-year claim ages; earnings test ignores the higher limit in the year of full retirement age and does not withhold spousal top-ups.
- Death of a spouse is modeled on the Social Security tab only (the Roth tab assumes both live). The survivor claims the survivor benefit at once (or at 60), pension and wages end with the primary earner, lifespans are independent, IRMAA still uses the joint return from two years before, and there are no child or divorced-spouse benefits. The Social Security tab shows the claim-age grid as a red-to-green heat map, at fixed assumptions: heirs pay 22% on pre-tax money, spending falls to 75% after a death, no trust-fund cut, no Roth conversions.
- Cash left after spending and taxes is saved to the taxable account; 401(k)/HSA contributions are not credited to their own balances in the multi-year plan.
- IRMAA uses 2025 CMS tables indexed forward.
- Estate view is informational (exemption comparison only).
