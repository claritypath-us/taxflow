<script lang="ts">
  /** How much more stays invested when benefits start before 70. */
  import type { TaxRules } from '../../tax-core/types/taxRules';
  import type { ScenarioInputs } from '../../types/scenario';
  import { claimUpside, isCouple, type ClaimAssumptions } from '../../sim/claimAnalysis';
  import { expenseInflationFactor } from '../../sim/inflation';
  import { usd } from './format';

  interface Props {
    scenario: ScenarioInputs;
    rules: TaxRules;
    assumptions: ClaimAssumptions;
    startYear: number;
    claimAge: number;
    spouseClaimAge: number;
  }
  let { scenario, rules, assumptions, startYear, claimAge, spouseClaimAge }: Props = $props();

  const couple = $derived(isCouple(scenario));
  const upside = $derived(claimUpside(scenario, rules, assumptions, claimAge, spouseClaimAge, startYear));
  const waitingIsChosen = $derived(claimAge === 70 && (!couple || spouseClaimAge === 70));
  const waitLabel = $derived(couple ? 'you both wait until 70' : 'you wait until 70');
  const pct = (r: number): string => `${+(r * 100).toFixed(1)}%`;
  const inflation = $derived(Math.pow(expenseInflationFactor(scenario.inflation, 10), 0.1) - 1);
</script>

<div class="card">
  <h2 class="h-section">The upside of claiming at {claimAge}{couple ? ` (spouse at ${spouseClaimAge})` : ''}</h2>
  {#if waitingIsChosen}
    <p class="text-sm text-slate-600 mt-1">This is the wait-until-70 choice itself. Tap an earlier box to see what claiming sooner keeps invested.</p>
  {:else}
    <p class="text-sm text-slate-600 mt-1">
      You collect <strong>{usd(upside.collectedBefore70)}</strong> before you turn 70. That is money you do not have to take out of your
      investments, so they keep growing. Compared with waiting:
    </p>
    <div class="overflow-x-auto mt-3">
      <table class="w-full text-xs sm:text-sm tabular-nums">
        <thead>
          <tr class="text-slate-500">
            <th class="text-left font-medium py-1">Your age</th>
            <th class="text-right font-medium pl-2">Savings if {claimAge}{couple ? ` / ${spouseClaimAge}` : ''}</th>
            <th class="text-right font-medium pl-2">Savings if {waitLabel}</th>
            <th class="text-right font-medium pl-2">Difference</th>
          </tr>
        </thead>
        <tbody>
          {#each upside.rows as r (r.age)}
            {@const diff = r.chosen - r.waiting}
            <tr class="border-t border-slate-100">
              <th class="text-left font-normal py-1">{r.age}</th>
              <td class="text-right pl-2">{usd(r.chosen)}</td>
              <td class="text-right pl-2">{usd(r.waiting)}</td>
              <td class="text-right pl-2 font-semibold {diff >= 0 ? 'text-teal-800' : 'text-amber-700'}">{diff > 0 ? '+' : ''}{usd(diff)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="text-sm mt-3">
      {#if upside.caughtUpAge === null}
        Claiming early stays ahead at least to age 100.
      {:else}
        <strong>The lead lasts until about age {upside.caughtUpAge}.</strong> From then on, the bigger checks from waiting leave you with more.
      {/if}
    </p>
  {/if}
  <p class="text-xs text-slate-500 mt-2">
    Today's dollars, using your profile: returns of {pct(scenario.returnTaxDeferred)} pre-tax, {pct(scenario.returnTaxFree)} Roth and
    {pct(scenario.returnTaxable)} taxable, inflation about {pct(inflation)}, and taxes on withdrawals. Assumes steady returns{couple ? ' and that you both stay alive' : ''}.
    The boxes above also weigh how long you might live.
  </p>
</div>
