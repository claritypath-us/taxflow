<script lang="ts">
  /**
   * Grid of claim ages: yours down the side, your spouse's across the top (one
   * column when unmarried). Computed in a worker.
   */
  import { onDestroy } from 'svelte';
  import type { TaxRules } from '../../tax-core/types/taxRules';
  import type { ScenarioInputs } from '../../types/scenario';
  import { coupleBenefit, isCouple, type ClaimAssumptions, type ClaimPair, type HouseholdHealth } from '../../sim/claimAnalysis';
  import { spousalStartAge, ssAtClaimAge } from '../../sim/socialSecurity';
  import type { PairInput, PairOutput } from '../../sim/claimPairs.worker';
  import UpsideCard from './UpsideCard.svelte';
  import { usd, usdShort } from './format';

  interface Props {
    scenario: ScenarioInputs;
    rules: TaxRules;
    assumptions: ClaimAssumptions;
    health: HouseholdHealth;
    startYear: number;
  }
  let { scenario, rules, assumptions, health, startYear }: Props = $props();

  let pairs = $state<ClaimPair[]>([]);
  let pending = $state(true);
  let error = $state('');
  let picked = $state<ClaimPair | null>(null);
  let worker: Worker | null = null;
  const inputKey = $derived(JSON.stringify([scenario, assumptions, health, startYear]));

  function stop(): void {
    worker?.terminate();
    worker = null;
  }

  $effect(() => {
    const [base, a, h, year] = JSON.parse(inputKey) as [ScenarioInputs, ClaimAssumptions, HouseholdHealth, number];
    const input: PairInput = { base, assumptions: a, health: h, startYear: year, rules: $state.snapshot(rules) as TaxRules };
    stop();
    pending = true;
    error = '';
    picked = null;
    worker = new Worker(new URL('../../sim/claimPairs.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<PairOutput>) => {
      if (e.data.type === 'done') pairs = e.data.pairs;
      else error = e.data.message;
      pending = false;
      stop();
    };
    worker.onerror = (e) => { error = e.message || 'The comparison could not start.'; pending = false; stop(); };
    worker.postMessage(input);
  });
  onDestroy(stop);

  /** Phones drop the dollar sign so all nine columns fit. */
  let width = $state(1024);
  const narrow = $derived(width < 640);
  const couple = $derived(isCouple(scenario));
  const mine = $derived([...new Set(pairs.map(p => p.claimAge))]);
  const theirs = $derived([...new Set(pairs.map(p => p.spouseClaimAge))]);
  const top = $derived(Math.max(...pairs.map(p => p.expectedWealth)));
  const worst = $derived(Math.min(...pairs.map(p => p.expectedWealth)));
  const at = (c: number, s: number): ClaimPair | undefined => pairs.find(p => p.claimAge === c && p.spouseClaimAge === s);
  /** Pairs that pay out identically tie, e.g. when a spousal benefit starts the same year either way. */
  const isBest = (p: ClaimPair): boolean => top - p.expectedWealth < 1;

  /** Heat map stops, worst to best: red, yellow, green. All stay light enough for dark text. */
  const HEAT: Array<[number, number, number]> = [[248, 105, 107], [255, 235, 132], [99, 190, 123]];
  /**
   * Colour for a claim choice on the red (loses the most) to green (best) scale.
   * @param v Expected wealth of the choice.
   * @returns CSS rgb() colour.
   */
  function heat(v: number): string {
    const t = top - worst < 1 ? 1 : Math.min(1, Math.max(0, (v - worst) / (top - worst)));
    const k = t * (HEAT.length - 1);
    const i = Math.min(HEAT.length - 2, Math.floor(k));
    const f = k - i;
    return `rgb(${HEAT[i].map((c, n) => Math.round(c + (HEAT[i + 1][n] - c) * f)).join(',')})`;
  }

  /** The pair whose monthly amounts are written out: the one tapped, else a best one. */
  const shown = $derived(picked ?? pairs.find(isBest) ?? null);
  const amounts = $derived.by(() => {
    if (!shown) return null;
    const you = ssAtClaimAge(scenario.ssMonthlyAtFRA, shown.claimAge, scenario.ssFRA);
    if (!couple) return { you, spouse: 0, yourTopUp: 0, spouseStarts: 0 };
    const b = coupleBenefit({ ...scenario, spouseSSClaimAge: shown.spouseClaimAge }, shown.claimAge);
    // With no benefit of their own, the spouse is paid nothing until you have claimed.
    const spouseStarts = scenario.spouseSSMonthlyAtFRA > 0
      ? shown.spouseClaimAge
      : spousalStartAge(shown.spouseClaimAge, shown.claimAge, scenario.spouseAge, scenario.currentAge);
    return { you: you + (b?.yourTopUp ?? 0), spouse: (b?.spouseOwn ?? 0) + (b?.spouseTopUp ?? 0), yourTopUp: b?.yourTopUp ?? 0, spouseStarts };
  });
</script>

<svelte:window bind:innerWidth={width} />

<div class="card max-sm:px-2">
  {#if error}<p class="text-sm text-red-700" role="alert">{error}</p>{/if}
  {#if !pairs.length}
    <p class="text-sm text-slate-600" role="status">{pending ? 'Working out every claim age…' : ''}</p>
  {:else}
    <p class="text-sm text-slate-600">
      <strong>★ is the best choice.</strong> Every other box shows how much less you are expected to end up with than with the ★ choice. For example, <strong>−$73k</strong> means about $73,000 less in total, in today's dollars.
      {#if pending}<span role="status">Updating…</span>{/if}
    </p>
    <p class="mt-1 text-sm text-slate-600">
      That total is what you and your heirs would be left with after spending and taxes: your savings at death, with pre-tax accounts counted after the {Math.round(assumptions.heirTaxRate * 100)}% tax heirs would pay and less any spending your savings could not cover, averaged over how long {couple ? 'each of you' : 'you'} might live. Social Security you collect shows up as money you did not have to withdraw. Waiting pays more per month but starts later, so how long you live decides which choice wins.
    </p>
    <div class="mt-2 flex items-center gap-2 text-xs text-slate-600" aria-hidden="true">
      <span>Loses the most</span>
      <span class="h-2.5 w-40 rounded" style:background={`linear-gradient(to right, ${HEAT.map(c => `rgb(${c.join(',')})`).join(', ')})`}></span>
      <span>Best</span>
    </div>
    <div class="overflow-x-auto mt-3">
      <table class="w-full tabular-nums border-separate border-spacing-px sm:border-spacing-0.5 text-[9px] sm:text-sm">
        <thead>
          {#if couple}
            <tr><th></th><th colspan={theirs.length} class="font-medium text-slate-500 pb-1">Spouse claims at</th></tr>
          {/if}
          <tr>
            <th class="text-left font-medium text-slate-500 sm:pr-2">You<span class="max-sm:hidden"> claim at</span></th>
            {#each theirs as s (s)}<th class="sm:px-1">{couple ? s : ''}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each mine as c (c)}
            <tr>
              <th class="text-left sm:pr-2">{c}</th>
              {#each theirs as s (s)}
                {@const p = at(c, s)}
                {#if p}
                  {@const selected = shown?.claimAge === c && shown.spouseClaimAge === s}
                  <td class="p-0">
                    <button class="w-full sm:min-w-12 h-9 sm:h-10 px-0 whitespace-nowrap rounded cursor-pointer text-slate-900 {isBest(p) ? 'font-bold' : ''} {selected ? 'ring-2 ring-slate-900' : ''}"
                      style:background={heat(p.expectedWealth)} aria-pressed={selected}
                      aria-label={`You at ${c}${couple ? `, spouse at ${s}` : ''}: ${isBest(p) ? 'best' : `${usdShort(p.expectedWealth - top)} against the best`}`}
                      onclick={() => (picked = p)}>{#if isBest(p)}★{:else}{usdShort(p.expectedWealth - top).replace('$', narrow ? '' : '$$')}{/if}</button>
                  </td>
                {/if}
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if shown && amounts}
      <p class="mt-3 text-sm" aria-live="polite">
        <strong>You at {shown.claimAge}:</strong> {usd(amounts.you)} a month.
        {#if couple}
          <strong>Spouse at {shown.spouseClaimAge}:</strong> {usd(amounts.spouse)} a month{amounts.spouseStarts > shown.spouseClaimAge ? `, starting at ${amounts.spouseStarts} (once you have claimed)` : ''}.
          Together {usd(amounts.you + amounts.spouse)}.
        {/if}
        <span class="text-slate-500">Today's dollars.</span>
      </p>
    {/if}
    <p class="mt-2 text-xs text-slate-500">
      Weighs how long {couple ? 'each of you' : 'you'} might live, your spending, savings and taxes. An estimate, not advice.
    </p>
  {/if}
</div>

{#if shown}
  <UpsideCard {scenario} {rules} {assumptions} {startYear} claimAge={shown.claimAge} spouseClaimAge={shown.spouseClaimAge} />
{/if}
