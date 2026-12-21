<script lang="ts">
  /**
   * Stress-test results in plain language: the headline says what was compared,
   * and every card says what its number means.
   */
  import { mcResultStore } from '../../stores/mc';
  import { scenarioStore } from '../../stores/scenario';
  import { displayModeStore } from '../../stores/path';
  import { expenseInflationFactor } from '../../sim/inflation';
  import type { PercentileBand } from '../../sim/monteCarlo';

  /**
   * Compact dollars with a true minus sign.
   * @param n Amount.
   * @returns e.g. "−$40k" or "$1.20M".
   */
  function fmt(n: number): string {
    const a = Math.abs(n);
    const body = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${Math.round(a / 1e3)}k` : `${Math.round(a)}`;
    return `${n <= -0.5 ? '−' : ''}$${body}`;
  }

  const r = $derived($mcResultStore);
  const lastFactor = $derived(r ? expenseInflationFactor($scenarioStore.inflation, Math.max(0, r.totalBalanceByAge.length - 1)) : 1);
  const real = $derived($displayModeStore === 'real');
  const endAge = $derived($scenarioStore.planUntilAge);
  const wins = $derived(r ? r.probStrategyBeatsBaseline : 0);

  /**
   * Convert a future-dollar balance to the chosen display mode.
   * @param n Amount at the end of the plan.
   * @returns Amount in today's dollars when that mode is on.
   */
  const show = (n: number): number => (real ? n / lastFactor : n);

  /**
   * Describe the spread of outcomes between a bad and a good market.
   * @param b Percentile band.
   * @param f Optional conversion.
   * @returns e.g. "Bad market $1.2M · good market $4.0M".
   */
  const spread = (b: PercentileBand, f: (n: number) => number = n => n): string =>
    `Bad market ${fmt(f(b.p10))} · good market ${fmt(f(b.p90))}`;
</script>

{#if r}
  <section class="space-y-3" aria-label="Stress test results">
    <div class="card border-l-4 {wins >= 0.5 ? 'border-l-emerald-600 bg-emerald-50' : 'border-l-red-600 bg-red-50'}">
      <h2 class="text-sm font-medium text-slate-600">Does your conversion plan beat doing nothing?</h2>
      <p class="text-3xl font-bold tabular-nums mt-1">{(wins * 100).toFixed(0)}% of the time</p>
      <p class="text-sm text-slate-700 mt-1">
        We replayed your plan through {r.runs.toLocaleString()} randomly generated markets. In {Math.round(wins * r.runs).toLocaleString()} of them you finished at age {endAge}
        with <strong>more money</strong> by converting than by never converting. Both versions faced the same market each time, so the only difference is the conversions.
      </p>
      <p class="text-xs text-slate-500 mt-2">
        <strong>The baseline</strong> is your same plan with Roth conversions turned off: same balances, income, spending and market returns. Your conversion plan is set on the Plan tab.
      </p>
    </div>

    <div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
      <div class="card">
        <h3 class="text-xs uppercase tracking-wide text-slate-500">Extra money at age {endAge}</h3>
        <p class="text-2xl font-bold tabular-nums mt-1 {r.endingBalanceDelta.p50 >= 0 ? 'text-emerald-700' : 'text-red-700'}">{r.endingBalanceDelta.p50 >= 0 ? '+' : ''}{fmt(r.endingBalanceDelta.p50)}</p>
        <p class="text-xs text-slate-500 mt-1">Typical result, versus no conversions, in today's dollars, with pre-tax money counted after a 22% heir tax. {spread(r.endingBalanceDelta)}.</p>
      </div>
      <div class="card">
        <h3 class="text-xs uppercase tracking-wide text-slate-500">Lifetime tax paid, change</h3>
        <p class="text-2xl font-bold tabular-nums mt-1 {r.lifetimeTaxDelta.p50 <= 0 ? 'text-emerald-700' : 'text-red-700'}">{r.lifetimeTaxDelta.p50 > 0 ? '+' : ''}{fmt(r.lifetimeTaxDelta.p50)}</p>
        <p class="text-xs text-slate-500 mt-1">Typical change versus no conversions, in today's dollars. Below zero means you pay less tax overall. {spread(r.lifetimeTaxDelta)}.</p>
      </div>
      <div class="card {r.probDepletion > 0.1 ? 'border-amber-300 bg-amber-50' : ''}">
        <h3 class="text-xs uppercase tracking-wide text-slate-500">Chance of running out of money</h3>
        <p class="text-2xl font-bold tabular-nums mt-1">{(r.probDepletion * 100).toFixed(1)}%</p>
        <p class="text-xs text-slate-500 mt-1">
          {r.meanDepletionAge != null ? `When it happens, on average at age ${Math.round(r.meanDepletionAge)}.` : 'No scenario ran out of money.'} This is with your conversion plan.
        </p>
      </div>
      <div class="card">
        <h3 class="text-xs uppercase tracking-wide text-slate-500">Total savings at age {endAge}</h3>
        <p class="text-2xl font-bold tabular-nums mt-1">{fmt(show(r.endingTotalBalance.p50))}</p>
        <p class="text-xs text-slate-500 mt-1">Typical result with your plan{real ? ", in today's dollars" : ''}. {spread(r.endingTotalBalance, show)}.</p>
      </div>
      <div class="card">
        <h3 class="text-xs uppercase tracking-wide text-slate-500">Of that, in Roth at age {endAge}</h3>
        <p class="text-2xl font-bold tabular-nums mt-1">{fmt(show(r.endingTaxFree.p50))}</p>
        <p class="text-xs text-slate-500 mt-1">Tax-free money for you or your heirs. {spread(r.endingTaxFree, show)}.</p>
      </div>
    </div>
    <p class="text-xs text-slate-500">"Bad market" means 1 in 10 scenarios did worse than this; "good market" means 1 in 10 did better.</p>
  </section>
{/if}
