<script lang="ts">
  import { onDestroy } from 'svelte';
  import { rulesStore } from '../../stores/rules';
  import { scenarioStore, startYearStore } from '../../stores/scenario';
  import { pathStore } from '../../stores/path';
  import { activeProfile } from '../../stores/profiles';
  import { whatIfEdits } from '../../stores/whatIf';
  import { currentIncomeLimit, hasHealthCosts, MEDICARE_AGE } from '../../sim/healthPremium';
  import { blendedInflationRate } from '../../sim/inflation';
  import { irmaaNoSurchargeCeiling } from '../../sim/irmaa';
  import { deathProbability, longevity } from '../../sim/longevity';
  import { rmdStartAge } from '../../sim/rmd';
  import {
    evaluate, leversFromPlan, leversToStrategy, medicareSwitchAge, runBaseline, spouseDies, subsidyRoom, sweepMax,
    WHATIF_LAST_AGE, type GainPart, type Phase, type WhatIfLevers, type WhatIfOption, type WhatIfSearch,
  } from '../../sim/whatIf';
  import type { WhatIfReply, WhatIfRequest } from '../../sim/whatIf.worker';
  import type { YearState } from '../../types/yearState';
  import SliderNum from '../common/SliderNum.svelte';
  import Toggle from '../common/Toggle.svelte';
  import HealthQuotesForm from '../profile/HealthQuotesForm.svelte';
  import { fullUsd, shortUsd, signedUsd } from '../viz/format';
  import IncomeLimitsChart, { type IncomeRow } from '../viz/IncomeLimitsChart.svelte';
  import PaybackChart from '../viz/PaybackChart.svelte';
  import SweetSpotChart from '../viz/SweetSpotChart.svelte';
  import WithWithoutChart from '../viz/WithWithoutChart.svelte';

  const base = $derived($scenarioStore);
  const household = $derived($activeProfile.household);
  const rmdAge = $derived(rmdStartAge(household.birthYear));
  const switchAge = $derived(medicareSwitchAge(base));
  /** Someone in the household is still waiting for Medicare. */
  const preMedicare = $derived(switchAge > base.currentAge);
  const hasQuotes = $derived(hasHealthCosts(base) && preMedicare);

  /** Open at first when premiums are missing; after that only the user opens or closes it. */
  let quotesOpen = $state(!hasHealthCosts($scenarioStore));

  const start = $derived($pathStore ? leversFromPlan(base, $pathStore, rmdAge) : null);
  const levers = $derived<WhatIfLevers | null>(start ? { ...start, ...$whatIfEdits } : null);
  const edited = $derived(Object.keys($whatIfEdits).length > 0);

  /** Move one or more sliders. */
  function set(changes: Partial<WhatIfLevers>): void {
    $whatIfEdits = { ...$whatIfEdits, ...changes };
  }

  /** Move only the conversion sliders to a ready-made plan. */
  function tryOption(o: WhatIfOption): void {
    const { before, after, startAge, endAge, keepSubsidy } = o.levers;
    set({ before, after, startAge, endAge, keepSubsidy });
  }

  // ── Live results for the current sliders ─────────────────────────────────
  const none = $derived($rulesStore && levers ? runBaseline(base, levers, $rulesStore, $startYearStore) : null);
  const now = $derived($rulesStore && levers && none ? evaluate(base, levers, none, $rulesStore, $startYearStore) : null);

  let phasePick = $state<Phase>('before');
  const phase = $derived<Phase>(preMedicare ? phasePick : 'after');

  // ── Background search: sweet-spot curve and ready-made plans ─────────────
  let found = $state.raw<WhatIfSearch | null>(null);
  let foundPhase = $state<Phase>('before');
  let busy = $state(false);
  let failed = $state('');
  let worker: Worker | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Replace any search in progress with one for the current sliders. */
  function startSearch(req: WhatIfRequest): void {
    worker?.terminate();
    worker = new Worker(new URL('../../sim/whatIf.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WhatIfReply>) => {
      busy = false;
      if (e.data.type === 'done') { found = e.data.result; foundPhase = req.phase; failed = ''; }
      else failed = e.data.message;
    };
    worker.onerror = (e) => { busy = false; failed = e.message || 'the background calculation did not start'; };
    worker.postMessage(req);
  }

  $effect(() => {
    if (!$rulesStore || !levers) return;
    const req: WhatIfRequest = { base, levers, rules: $rulesStore, startYear: $startYearStore, phase };
    busy = true;
    clearTimeout(timer);
    timer = setTimeout(() => startSearch(req), 120);
  });
  onDestroy(() => { clearTimeout(timer); worker?.terminate(); });

  // ── What the numbers mean ────────────────────────────────────────────────
  const youPoint = $derived(levers && now ? { amount: levers[phase], gain: now.gain } : null);
  /** Conversion that exactly reaches the subsidy limit in the first year. */
  const room = $derived($rulesStore && levers && hasQuotes ? subsidyRoom(base, levers, $rulesStore, $startYearStore) : 0);
  const bestOption = $derived(found?.options.length ? found.options.reduce((a, b) => (b.gain > a.gain ? b : a)) : null);
  const converting = $derived(now != null && now.path.years.some(y => y.conversion > 1));

  /** First year with a conversion, with and without it. */
  const firstYear = $derived.by((): { you: YearState; none: YearState } | null => {
    if (!now || !none) return null;
    const i = Math.max(0, now.path.years.findIndex(y => y.conversion > 1));
    return { you: now.path.years[i], none: none.years[i] };
  });
  const income = (y: YearState): number => (y.subsidyLimit > 0 ? y.marketplaceMagi : y.magi);
  const tax = (y: YearState): number => y.federalTax + y.stateTax;
  const firstCost = $derived(firstYear ? tax(firstYear.you) - tax(firstYear.none) + firstYear.you.healthPremium - firstYear.none.healthPremium : 0);
  const lostSubsidyYears = $derived(now && levers ? now.path.years.filter(y => y.subsidyLimit > 0 && y.marketplaceMagi > y.subsidyLimit).length : 0);
  /** Income so low that no marketplace subsidy is available at all. */
  const tooLow = $derived(none != null && hasQuotes && none.years[0].marketplaceMagi < none.years[0].subsidyLimit / 4);

  const life = $derived(longevity(base.currentAge, household.sex, household.longevityOutlook));
  /** The spouse is set to die before the chosen lifespan. */
  const alone = $derived(levers != null && spouseDies(base, levers));
  /** The subsidy limit is for today's household, so an earlier death is not offered while it applies. */
  const minSpouseUntil = $derived(hasQuotes ? Math.max(base.currentAge, switchAge - 1) : base.currentAge);

  /** Conversions that actually happen, in the dollars of each year. */
  const converted = $derived.by(() => {
    const ys = now?.path.years.filter(y => y.conversion > 1) ?? [];
    return { years: ys.length, total: ys.reduce((t, y) => t + y.conversion, 0), first: ys[0]?.age, last: ys[ys.length - 1]?.age };
  });
  /** Slider amounts that the start and stop ages switch off. */
  const cancelled = $derived.by((): string => {
    if (!levers) return '';
    if (levers.endAge < levers.startAge) return 'You stop before you start, so nothing is converted.';
    if (!preMedicare) return '';
    if (levers.after > 0 && levers.endAge < switchAge) return `Stopping after ${levers.endAge} cancels the ${shortUsd(levers.after)} a year from age ${switchAge}. The choices compared on this page also stop at ${levers.endAge}.`;
    if (levers.before > 0 && levers.startAge >= switchAge) return `Starting at ${levers.startAge} cancels the ${shortUsd(levers.before)} a year before Medicare.`;
    return '';
  });

  const PART_TEXT: Record<GainPart['id'], string> = {
    taxNow: 'Income tax in the years you convert',
    health: 'Health premiums before Medicare',
    taxLater: 'Income tax in all other years',
    irmaa: 'Medicare surcharges (IRMAA)',
    heirs: 'Tax on pre-tax money left at the end',
    other: 'Accounts growing at different rates, and unpaid spending',
  };

  /** Chance that at least one partner lives to the primary's given age. */
  function chanceToReach(age: number): number {
    let me = 1;
    let them = base.spouseAge > 0 && !alone ? 1 : 0;
    for (let i = 0; i < age - base.currentAge; i++) {
      me *= 1 - deathProbability(base.currentAge + i, household.sex, household.longevityOutlook);
      them *= 1 - deathProbability(base.spouseAge + i, household.spouseSex, household.spouseLongevityOutlook);
    }
    return 1 - (1 - me) * (1 - them);
  }

  /** The same chance in words that never claim certainty. */
  function chanceText(age: number): string {
    const pct = Math.round(chanceToReach(age) * 100);
    return pct >= 99 ? 'better than 98%' : pct < 1 ? 'under 1%' : `about ${pct}%`;
  }

  // ── Chart rows, today's dollars ──────────────────────────────────────────
  const incomeRows = $derived.by((): IncomeRow[] => {
    if (!now || !none || !levers) return [];
    const rate = blendedInflationRate(base.inflation);
    return now.path.years.filter(y => y.age <= levers.liveUntil).map((y, i) => {
      const f = y.inflationFactor;
      const oldest = Math.max(y.age, y.spouseAge ?? 0);
      const irmaa = base.includeIRMAA && oldest + 2 >= MEDICARE_AGE ? irmaaNoSurchargeCeiling(alone && y.age + 2 > levers.spouseUntil ? 'single' : base.filingStatus, y.year + 2, rate) : null;
      const limit = y.subsidyLimit > 0 ? y.subsidyLimit : irmaa;
      return {
        age: y.age, rmd: y.rmd / f, conversion: y.conversion / f,
        other: Math.max(0, income(y) - y.rmd - y.conversion) / f,
        without: income(none.years[i]) / f,
        limit: limit == null ? null : limit / f,
        limitKind: y.subsidyLimit > 0 ? 'subsidy' : irmaa != null ? 'irmaa' : null,
      };
    });
  });
  const MEASURES = [
    { id: 'health', label: 'Health costs', note: 'Premiums before Medicare plus Medicare surcharges (IRMAA).', of: (y: YearState): number => y.healthPremium + y.irmaaPartB + y.irmaaPartD },
    { id: 'tax', label: 'Income tax', note: 'Federal and state.', of: tax },
    { id: 'rmd', label: 'RMDs', note: 'Withdrawals you are forced to take from pre-tax accounts.', of: (y: YearState): number => y.rmd },
  ];
  let measureId = $state('health');
  const measure = $derived(MEASURES.find(m => m.id === measureId) ?? MEASURES[0]);
  const measureRows = $derived(
    now && none && levers
      ? now.path.years.filter(y => y.age <= levers.liveUntil).map((y, i) => ({ age: y.age, you: measure.of(y) / y.inflationFactor, none: measure.of(none.years[i]) / y.inflationFactor }))
      : [],
  );

  const OPTION_TEXT: Record<WhatIfOption['id'], { name: string; how: string }> = {
    wait: { name: 'Wait for Medicare', how: 'No conversions until everyone is on Medicare.' },
    under: { name: 'Stay under the subsidy limit', how: 'Convert up to the limit now, more after Medicare.' },
    over: { name: 'Give up the subsidy', how: 'Convert past the limit and pay full price.' },
    best: { name: 'Best amounts found', how: 'The yearly amounts that leave you the most.' },
  };

  let saved = $state(false);
  /** Write the conversion amounts and ages to the profile; the other sliders stay what-ifs. */
  function savePlan(): void {
    if (!levers) return;
    const strategy = leversToStrategy(levers, switchAge);
    const { liveUntil, spouseUntil, heirTaxRate, annualSpending, growth, baselineMagi } = $whatIfEdits;
    const rest: Partial<WhatIfLevers> = { liveUntil, spouseUntil, heirTaxRate, annualSpending, growth, baselineMagi };
    $activeProfile.plans.rothStrategy = strategy;
    $whatIfEdits = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    saved = true;
    setTimeout(() => (saved = false), 2500);
  }
</script>

{#if levers && now && none}
  <div class="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-4 items-start">
    <div class="space-y-4 min-w-0 lg:sticky lg:top-32 lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto">
      <section class="card space-y-4" aria-labelledby="wi-conv">
        <h2 id="wi-conv" class="h-section">Roth conversions</h2>
        {#if preMedicare}
          <SliderNum label={`Convert each year until Medicare (before age ${switchAge})`} value={levers.before} min={0} max={sweepMax(base, levers, 'before')} step={500}
            onchange={(v) => { set({ before: v }); phasePick = 'before'; }} />
        {/if}
        <SliderNum label={preMedicare ? `Convert each year from age ${switchAge}` : 'Convert each year'} value={levers.after} min={0} max={sweepMax(base, levers, 'after')} step={500}
          onchange={(v) => { set({ after: v }); phasePick = 'after'; }} />
        <SliderNum label="Start at age" kind="int" value={levers.startAge} min={base.currentAge} max={90} step={1} onchange={(v) => set({ startAge: v })} />
        <SliderNum label="Stop after age" kind="int" value={levers.endAge} min={base.currentAge} max={90} step={1} onchange={(v) => set({ endAge: v })} />
        {#if converted.years > 0}
          <p class="text-sm">Converts <strong>{shortUsd(converted.total)}</strong> in total: {converted.years} {converted.years === 1 ? `year, at age ${converted.first}` : `years, ages ${converted.first} to ${converted.last}`}.</p>
        {/if}
        {#if cancelled}<p class="text-sm text-amber-900" role="status">{cancelled}</p>{/if}
        {#if hasQuotes}
          <Toggle label="Never cross the subsidy limit" bind:checked={() => levers.keepSubsidy, (v) => set({ keepSubsidy: v })} help="Trims the conversion in any year it would cost you the subsidy." />
        {/if}
        <div class="flex flex-wrap gap-2">
          <button class="btn-primary" onclick={savePlan}>{saved ? 'Saved ✓' : 'Save to my plan'}</button>
          <button class="btn-ghost" onclick={() => ($whatIfEdits = {})} disabled={!edited}>Reset sliders</button>
        </div>
        <p class="text-xs text-slate-500">Saves the conversion amounts and ages. The sliders below only test ideas and never change your profile.</p>
      </section>

      <section class="card space-y-4" aria-labelledby="wi-life">
        <h2 id="wi-life" class="h-section">What if…</h2>
        <SliderNum label="I live to age" kind="int" value={levers.liveUntil} min={base.currentAge + 1} max={WHATIF_LAST_AGE} boxMax={WHATIF_LAST_AGE} step={1} onchange={(v) => set({ liveUntil: Math.max(base.currentAge + 1, v) })}
          help={`Half of people like you reach ${life.median}, one in four reach ${life.oneInFour}.`} />
        {#if base.spouseAge > 0 && levers.liveUntil > minSpouseUntil}
          <SliderNum label="My spouse lives until I am" kind="int" value={alone ? levers.spouseUntil : levers.liveUntil} min={minSpouseUntil} max={levers.liveUntil} boxMax={levers.liveUntil} step={1}
            onchange={(v) => set({ spouseUntil: v >= levers.liveUntil ? 0 : Math.max(minSpouseUntil, v) })}
            help={alone ? `From age ${levers.spouseUntil + 1} you file as single, get the larger Social Security benefit and spend ${Math.round((base.survivorSpendingPct ?? 0.75) * 100)}% as much.` : 'You both live as long. Move it down to see what filing as single does.'} />
        {/if}
        {#if hasQuotes}
          <SliderNum label="My income before converting (MAGI)" value={levers.baselineMagi || Math.round(none.years[0].marketplaceMagi)} min={0} max={Math.round((currentIncomeLimit(base) ?? 100000) * 1.5 / 1000) * 1000} step={500} onchange={(v) => set({ baselineMagi: v })}
            help="This year. Later years follow your plan." />
        {/if}
        <SliderNum label="I spend per year" value={levers.annualSpending} min={0} max={Math.max(100000, Math.ceil(base.annualSpending * 2 / 10000) * 10000)} step={1000} onchange={(v) => set({ annualSpending: v })} />
        <SliderNum label="My investments grow by" kind="pct" value={levers.growth} min={0} max={0.12} boxMax={0.2} step={0.0025} onchange={(v) => set({ growth: v })}
          help="Pre-tax and Roth money grow at the same rate here, so the result shows the effect of tax alone." />
        <SliderNum label="Tax rate on pre-tax money left at the end" kind="pct" value={levers.heirTaxRate} min={0} max={0.4} boxMax={0.6} step={0.01} onchange={(v) => set({ heirTaxRate: v })}
          help="What your heirs would pay. Lower it if they earn less or it goes to charity." />
      </section>

      {#if preMedicare}
        <details class="card" bind:open={quotesOpen}>
          <summary class="h-section cursor-pointer flex items-center">My health insurance</summary>
          <div class="space-y-3 pt-2">
            <Toggle label="I buy my own insurance (ACA marketplace)" bind:checked={() => $activeProfile.health.coverage === 'marketplace', (v) => ($activeProfile.health.coverage = v ? 'marketplace' : 'none')} />
            {#if $activeProfile.health.coverage === 'marketplace'}<HealthQuotesForm />{/if}
          </div>
        </details>
      {/if}
    </div>

    <div class="space-y-4 min-w-0">
      {#if $activeProfile.health.coverage === 'marketplace' && preMedicare && !hasQuotes}
        <p class="card border-amber-300 bg-amber-50 text-sm"><strong>Your health premiums are not included yet.</strong> Fill in “My health insurance” on this page. Until then, these results leave out what conversions do to your premium.</p>
      {/if}

      <section class="card" aria-live="polite">
        {#if !converting}
          <h2 class="h-section">Not converting</h2>
          <p class="mt-1">Move a conversion slider to see what it costs and when it pays back.</p>
        {:else if now.paybackAge != null}
          <h2 class="h-section">Worth it if you live past {now.paybackAge}</h2>
          <p class="mt-1">You end up <strong>{shortUsd(now.gain)}</strong> ahead at {levers.liveUntil}. The chance is {chanceText(now.paybackAge)} {base.spouseAge > 0 && !alone ? 'that at least one of you lives' : 'that you live'} to {now.paybackAge}.</p>
        {:else}
          <h2 class="h-section">Not worth it by age {levers.liveUntil}</h2>
          <p class="mt-1">You would be <strong>{shortUsd(Math.abs(now.gain))}</strong> behind compared with not converting.</p>
        {/if}
        {#if lostSubsidyYears > 0}
          <p class="mt-1 text-amber-900">Income is over the health subsidy limit in {lostSubsidyYears} {lostSubsidyYears === 1 ? 'year' : 'years'}, so you pay full price then.</p>
        {/if}
        {#if tooLow}
          <p class="mt-1 text-amber-900">This income is below the poverty level, where marketplace subsidies generally stop. The premium shown would be too low, and a small conversion that lifts income above that level could protect the subsidy. Medicaid may apply.</p>
        {/if}

        {#if firstYear}
          <h3 class="text-sm font-semibold mt-4">{converting ? 'First converting year' : 'This year'} (age {firstYear.you.age})</h3>
          <dl class="grid grid-cols-2 xl:grid-cols-4 gap-3 mt-2">
            <div class="rounded-lg bg-slate-50 p-3">
              <dt class="text-xs text-slate-500">Income (MAGI)</dt>
              <dd class="text-lg font-semibold tabular-nums">{fullUsd(income(firstYear.you))}</dd>
              <dd class="text-xs text-slate-500">{fullUsd(income(firstYear.none))} without converting</dd>
            </div>
            {#if firstYear.you.subsidyLimit > 0}
              <div class="rounded-lg p-3 {firstYear.you.marketplaceMagi > firstYear.you.subsidyLimit ? 'bg-amber-50' : 'bg-slate-50'}">
                <dt class="text-xs text-slate-500">Health premium per month</dt>
                <dd class="text-lg font-semibold tabular-nums">{fullUsd(firstYear.you.healthPremium / 12)}</dd>
                <dd class="text-xs text-slate-500">{fullUsd(firstYear.none.healthPremium / 12)} without converting</dd>
              </div>
            {/if}
            <div class="rounded-lg bg-slate-50 p-3">
              <dt class="text-xs text-slate-500">Extra income tax</dt>
              <dd class="text-lg font-semibold tabular-nums">{fullUsd(tax(firstYear.you) - tax(firstYear.none))}</dd>
              <dd class="text-xs text-slate-500">federal and state</dd>
            </div>
            {#if converting}
              <div class="rounded-lg bg-slate-50 p-3">
                <dt class="text-xs text-slate-500">Cost per $100 converted</dt>
                <dd class="text-lg font-semibold tabular-nums">${((firstCost / firstYear.you.conversion) * 100).toFixed(0)}</dd>
                <dd class="text-xs text-slate-500">{firstYear.you.subsidyLimit > 0 ? 'tax and extra premium' : 'tax'}, on {fullUsd(firstYear.you.conversion)}</dd>
              </div>
            {/if}
          </dl>
        {/if}
        {#if converting}
          <h3 class="text-sm font-semibold mt-4">What makes up the {signedUsd(now.gain)}</h3>
          <table class="w-full text-sm tabular-nums mt-1">
            <thead><tr class="text-left text-xs text-slate-500 border-b border-slate-200">
              <th class="py-2 pr-3 font-medium">Compared with not converting</th>
              <th class="py-2 pr-3 font-medium text-right">Paid or saved</th>
              <th class="py-2 font-medium text-right">Effect at {levers.liveUntil}</th>
            </tr></thead>
            <tbody>
              {#each now.parts as p (p.id)}
                <tr class="border-b border-slate-100">
                  <td class="py-1.5 pr-3">{PART_TEXT[p.id]}</td>
                  <td class="py-1.5 pr-3 text-right">{p.id === 'other' ? '' : signedUsd(p.paid)}</td>
                  <td class="py-1.5 text-right">{signedUsd(p.effect)}</td>
                </tr>
              {/each}
            </tbody>
            <tfoot><tr class="font-semibold"><td class="py-2 pr-3">Net gain</td><td></td><td class="py-2 text-right">{signedUsd(now.gain)}</td></tr></tfoot>
          </table>
          <p class="text-xs text-slate-500 mt-1">Today's dollars. Plus leaves you with more, minus with less. The effect includes the growth that money would have earned by {levers.liveUntil}. Your lifetime RMDs change by {signedUsd(now.extraRmd)}.</p>
        {/if}
      </section>

      {#if failed}<p class="card border-red-300 text-sm text-red-800">The comparison could not be calculated: {failed}</p>{/if}

      {#if found && youPoint && foundPhase === phase}
        <section class="card" aria-labelledby="wi-sweet">
          <div class="flex flex-wrap items-center gap-2 justify-between">
            <h2 id="wi-sweet" class="h-section">Where you are, and where the best amount is</h2>
            {#if preMedicare}
              <div class="flex gap-2">
                <button class={phase === 'before' ? 'btn-primary' : 'btn-ghost'} aria-pressed={phase === 'before'} onclick={() => (phasePick = 'before')}>Before Medicare</button>
                <button class={phase === 'after' ? 'btn-primary' : 'btn-ghost'} aria-pressed={phase === 'after'} onclick={() => (phasePick = 'after')}>After</button>
              </div>
            {/if}
          </div>
          <div class="transition-opacity {busy ? 'opacity-60 delay-300' : ''}">
            <SweetSpotChart curve={found.curve} best={found.best} you={youPoint} room={phase === 'before' && !levers.keepSubsidy ? room : 0} liveUntil={levers.liveUntil} onpick={(a) => set({ [phase]: a })} />
          </div>
          <p class="text-xs text-slate-500">How much more (or less) you have at {levers.liveUntil} than without converting. Only this one slider changes along the line.</p>
        </section>
      {/if}

      {#if found && bestOption}
        <section class="card" aria-labelledby="wi-opt">
          <h2 id="wi-opt" class="h-section">Your choices side by side</h2>
          <p class="text-sm text-slate-600">Best amounts found for each approach, with your other sliders as they are.</p>
          <div class="relative overflow-x-auto mt-2 transition-opacity {busy ? 'opacity-60 delay-300' : ''}">
            <table class="w-full text-sm tabular-nums">
              <thead><tr class="text-left text-xs text-slate-500 border-b border-slate-200">
                <th class="py-2 pr-3 font-medium">Approach</th><th class="py-2 pr-3 font-medium text-right">Per year</th>
                {#if hasQuotes}<th class="py-2 pr-3 font-medium text-right">Extra premiums</th>{/if}
                <th class="py-2 pr-3 font-medium text-right">Ahead from age</th><th class="py-2 pr-3 font-medium text-right">At {levers.liveUntil}</th><th></th>
              </tr></thead>
              <tbody>
                <tr class="border-b border-slate-100 bg-blue-50">
                  <td class="py-2 pr-3 pl-2"><strong>● Your sliders</strong></td>
                  <td class="py-2 pr-3 text-right">{preMedicare ? `${shortUsd(levers.before)}, then ` : ''}{shortUsd(levers.after)}</td>
                  {#if hasQuotes}<td class="py-2 pr-3 text-right">{signedUsd(now.extraHealth)}</td>{/if}
                  <td class="py-2 pr-3 text-right">{now.paybackAge ?? 'Never'}</td><td class="py-2 pr-3 text-right font-semibold">{signedUsd(now.gain)}</td><td></td>
                </tr>
                {#each found.options as o (o.id)}
                  <tr class="border-b border-slate-100">
                    <td class="py-2 pr-3 pl-2"><span class="font-medium">{o === bestOption ? '★ ' : ''}{OPTION_TEXT[o.id].name}</span><span class="block text-xs text-slate-500">{OPTION_TEXT[o.id].how}</span></td>
                    <td class="py-2 pr-3 text-right">{preMedicare ? `${shortUsd(o.firstConversion)}, then ` : ''}{shortUsd(o.levers.after)}</td>
                    {#if hasQuotes}<td class="py-2 pr-3 text-right">{signedUsd(o.extraHealth)}</td>{/if}
                    <td class="py-2 pr-3 text-right">{o.paybackAge ?? 'Never'}</td><td class="py-2 pr-3 text-right font-semibold">{signedUsd(o.gain)}</td>
                    <td class="py-1 text-right"><button class="btn-ghost whitespace-nowrap" onclick={() => tryOption(o)}>Try it<span class="sr-only">: {OPTION_TEXT[o.id].name}</span></button></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </section>
      {/if}

      <section class="card" aria-labelledby="wi-pay">
        <h2 id="wi-pay" class="h-section">When it pays back</h2>
        <PaybackChart you={now.advantage} best={bestOption?.advantage ?? null} bestLabel={bestOption ? `★ ${OPTION_TEXT[bestOption.id].name}` : ''} paybackAge={now.paybackAge}
          liveUntil={levers.liveUntil} medicareAge={switchAge} {rmdAge} medianAge={life.median} />
      </section>

      <section class="card" aria-labelledby="wi-inc">
        <h2 id="wi-inc" class="h-section">Your income against the limits</h2>
        <p class="text-sm text-slate-600">{hasQuotes ? 'Before Medicare, crossing the red line costs the health subsidy. ' : ''}From two years before Medicare, crossing it raises your Medicare premium two years later.</p>
        <IncomeLimitsChart rows={incomeRows} />
      </section>

      <section class="card" aria-labelledby="wi-mea">
        <div class="flex flex-wrap items-center gap-2 justify-between">
          <h2 id="wi-mea" class="h-section">{measure.label} each year</h2>
          <div class="flex gap-2">
            {#each MEASURES as m (m.id)}<button class={m.id === measureId ? 'btn-primary' : 'btn-ghost'} aria-pressed={m.id === measureId} onclick={() => (measureId = m.id)}>{m.label}</button>{/each}
          </div>
        </div>
        <p class="text-sm text-slate-600">{measure.note}</p>
        <WithWithoutChart rows={measureRows} label={measure.label} />
      </section>
    </div>
  </div>
{/if}
