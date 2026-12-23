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
6. **Not carried over:** Sankey / budget pie views from tax-talaivaa (the unused components were deleted in Dec 2026), per-lever slider UI (replaced by the profile + what-if sliders).

## Known limits in TAXFLOW (planning-grade, not filing-grade)
- State tax starts from federal taxable income less exclusions; state-specific deductions/credits are not modeled. NJ exclusion is approximated.
- No AMT computation (warning only), QBI deduction, additional 0.9% Medicare tax, credits other than the (non-refundable) child tax credit, or Medicaid. Self-employment tax is in the totals (Social Security part capped at the wage base).
- Marketplace premiums come from published Georgia prices (2026 and 2027) or the user's typed numbers. Later years project the last price with healthcare inflation and the income limit with general inflation; the last income-share table is kept. The lookup prices adults only, at non-smoker rates; age-based increases are modeled there but not with typed numbers. The loss of subsidy below the poverty level is a warning only. Medicaid and the children's part of the benchmark premium are not modeled. A plan sold in only one published year follows the benchmark's price change in the other. The self-employed health insurance deduction is not modeled.
- With quotes entered, modeled income before Medicare is shifted by the gap between the stated MAGI and the plan's own first-year figure. The shift changes tax and premiums, not cash.
- Social Security: whole-year claim ages; earnings test ignores the higher limit in the year of full retirement age and does not withhold spousal top-ups.
- Death of a spouse is modeled on the Social Security tab only (the Roth tab assumes both live). The survivor claims the survivor benefit at once (or at 60), pension and wages end with the primary earner, lifespans are independent, IRMAA still uses the joint return from two years before, and there are no child or divorced-spouse benefits. The Social Security tab shows the claim-age grid as a red-to-green heat map, at fixed assumptions: heirs pay 22% on pre-tax money, spending falls to 75% after a death, no trust-fund cut, no Roth conversions.
- Cash left after spending and taxes is saved to the taxable account; 401(k)/HSA contributions are not credited to their own balances in the multi-year plan.
- IRMAA uses 2025 CMS tables indexed forward.
- The Roth tab's "money left" verdicts, sweep optimum and Monte Carlo delta count pre-tax money after a 22% heir tax (`HEIR_TAX_RATE`), like the Social Security tab. Gross balances are still shown in the year-by-year views.
- The spousal top-up is half the partner's full-retirement-age benefit less the receiver's own PIA; delayed credits do not reduce it.
- Estate view is informational (exemption comparison only).

# Calculation audit of TAXFLOW (Dec 2026)

Fixed:
1. **2025 rules predated OBBBA.** Standard deduction is now $15,750 / $31,500 / $23,625, SALT cap $40,000 (phased down above $500K MAGI to $10,000), child tax credit $2,200, and the $6,000 senior deduction.
2. **Senior deduction.** The $6,000 OBBBA deduction is now its own layer: it phases out at 6% over $75K / $150K, ends after 2028 and is not available to separate filers. The age-65 add-on is never phased out and is indexed in projected years. (2026 had combined both and phased the add-on too.)
3. **SALT cap phase-down.** OBBBA shrinks the cap by 30% of MAGI over $500K/$505K, not below $10,000; the cap reverts to $10,000 after 2029. The old code phased the deduction to zero.
4. **Child tax credit phase-out** was multiplied by the number of children and rounded down; it is $50 per $1,000 or part of $1,000, once per return.
5. **MAGI.** IRMAA MAGI is AGI + tax-exempt interest; untaxed Social Security is not part of it. The senior deduction, SALT, CTC and NIIT phase-outs now use AGI (their MAGI equals AGI without foreign-income exclusions), not a figure inflated by untaxed Social Security and municipal interest.
6. **Social Security provisional income** now subtracts above-the-line adjustments (401(k), HSA, ½ SE tax, SE health insurance), per Pub 915.
7. **Self-employment tax** was computed but left out of total tax and amount owed; it is now included, with the 12.4% part capped at the Social Security wage base after W-2 wages.
8. **IRMAA for married filing separately** used single tiers; it now uses the two separate-filer tiers ($106K / $394K).
9. **Georgia** flat rate: 5.39% for 2024 (HB 1015) and 5.19% for 2025 (HB 111).
10. **Roth fill-bracket.** The bracket check counted qualified dividends and gains as bracket "spill" and cut conversions far below the bracket top; it now uses ordinary taxable income. Conversion sizing starts from the year's real deduction (senior deduction, itemizing) instead of the bare standard deduction.
11. **IRMAA avoidance** zeroed a conversion whenever other income already exceeded the first tier. It now keeps conversions within the tier the year's income lands in, stepping along the measured MAGI slope (conversion tax paid by selling appreciated shares raises MAGI more than 1:1).
12. **Plan start year.** The Roth tab simulated from the calendar year, not the profile's tax year that ages are measured from. Its stores now pass the tax year; the path store reuses the comparison's path instead of simulating it again.
13. **Year-by-year AGI** was gross income; it is AGI.
14. **Screen text.** MAGI build-up no longer adds untaxed Social Security; the deduction waterfall shows pre-tax adjustments and medical; the bracket stack colours each bracket by its rate and starts ordinary brackets at zero; the state table's current row includes local tax; verdicts handle a plan with no conversions; the IRMAA toggle and premium help text describe what the model does; the pre-2018-brackets law option no longer claims the TCJA sunsets.
15. **Withdrawal order.** When a draw raised the year's tax, the rest was taken from the next account even though the first still had money, adding needless IRA withdrawals. Each account is now used up first.
