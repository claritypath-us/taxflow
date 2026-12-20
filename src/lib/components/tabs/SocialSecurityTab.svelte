<script lang="ts">
  /** When to claim Social Security: slider, comparison charts and tradeoffs. */
  import { activeProfile } from '../../stores/profiles';
  import { rulesStore } from '../../stores/rules';
  import { planStartYear, primaryAge, profileToScenario } from '../../profile/adapters';
  import {
    analyzeClaims, breakEvenAge, claimAgesFor, isCouple, TRUST_FUND_CUT, TRUST_FUND_YEAR,
    type ClaimAssumptions, type ClaimOption, type ClaimYear, type DeathCase, type HouseholdHealth,
  } from '../../sim/claimAnalysis';
  import { MAX_AGE, OUTLOOK_OPTIONS, SEX_OPTIONS } from '../../sim/longevity';
  import { rmdStartAge } from '../../sim/rmd';
  import { fraLabel, survivorBenefit } from '../../sim/socialSecurity';
  import Num from '../common/Num.svelte';
  import Toggle from '../common/Toggle.svelte';
  import Pick from '../common/Pick.svelte';
  import LineChart from '../ss/LineChart.svelte';
  import IncomeBars from '../ss/IncomeBars.svelte';
  import StressPanel from '../ss/StressPanel.svelte';
  import PairGrid from '../ss/PairGrid.svelte';
  import { SERIES, usd, usdShort } from '../ss/format';

  // Derive straight from the store: edits mutate the profile in place, so an
  // intermediate `$derived($activeProfile)` would never signal a change.
  const age = $derived(primaryAge($activeProfile));
  const saved = $derived(profileToScenario($activeProfile));
  const startYear = $derived(planStartYear($activeProfile));
  const ages = $derived(claimAgesFor(saved, 'you'));
  const lastAge = $derived(ages[ages.length - 1] ?? 70);
  const rmdAge = $derived(rmdStartAge($activeProfile.household.birthYear));

  // What-ifs live on this tab only; null spending means "use the profile's".
  let spendingOverride = $state<number | null>(null);
  let returnShift = $state(0);
  let trustFundCut = $state(false);
  let heirTaxRate = $state(0.22);
  let includeRoth = $state(false);
  let claimPick = $state<number | null>(null);
  let livePick = $state<number | null>(null);
  let spousePick = $state<number | null>(null);
  let survivorPct = $state(0.75);
  let view = $state<string>('both');
  let deathPick = $state(80);

  const married = $derived($activeProfile.household.filingStatus.startsWith('married'));
  const couple = $derived(isCouple(saved));
  const spouseAges = $derived(couple ? claimAgesFor(saved, 'spouse') : []);
  const noRecord = $derived(couple && saved.spouseSSMonthlyAtFRA <= 0);
  const spouseClaim = $derived(
    spouseAges.length ? Math.min(spouseAges[spouseAges.length - 1], Math.max(spouseAges[0], spousePick ?? $activeProfile.benefits.spouseSSClaimAge)) : $activeProfile.benefits.spouseSSClaimAge,
  );
  /** The profile's scenario with the spouse claim age being explored. */
  const base = $derived({ ...saved, spouseSSClaimAge: spouseClaim });
  const hasBenefit = $derived(saved.ssMonthlyAtFRA > 0 || (couple && saved.spouseSSMonthlyAtFRA > 0));
  const ready = $derived(hasBenefit && !(married && !couple));

  /** The first death shown in the detail charts, or null for both living on. */
  const death = $derived<DeathCase | null>(
    couple && (view === 'you' || view === 'spouse')
      ? { who: view, age: Math.max(view === 'you' ? age : saved.spouseAge, deathPick) }
      : null,
  );
  const assumptions = $derived<ClaimAssumptions>({
    annualSpending: spendingOverride ?? $activeProfile.plan.annualSpending,
    returnShift, trustFundCut, heirTaxRate, includeRoth, survivorSpendingPct: survivorPct, death,
  });
  const health = $derived<HouseholdHealth>({
    sex: $activeProfile.household.sex,
    outlook: $activeProfile.household.longevityOutlook,
    spouseSex: $activeProfile.household.spouseSex,
    spouseOutlook: $activeProfile.household.spouseLongevityOutlook,
  });

  const analysis = $derived(
    $rulesStore && ready && assumptions.annualSpending > 0
      ? analyzeClaims(base, $rulesStore, assumptions, health, startYear)
      : null,
  );

  const claim = $derived(Math.min(lastAge, Math.max(ages[0] ?? 62, claimPick ?? $activeProfile.benefits.ssClaimAge)));
  const liveTo = $derived(Math.min(MAX_AGE, Math.max(70, age, livePick ?? analysis?.life.median ?? 85)));
  const option = (a: number): ClaimOption | undefined => analysis?.options.find(o => o.claimAge === a);
  const picked = $derived(option(claim));
  const earliest = $derived(analysis?.options[0]);
  const fraYear = $derived(Math.round(base.ssFRA ?? 67));
  /** The claim ages shown side by side: earliest, your pick, full retirement age and 70. */
  const compared = $derived(
    [...new Set([ages[0], claim, Math.max(ages[0] ?? 62, fraYear), lastAge])]
      .sort((a, b) => a - b)
      .map(option)
      .filter((o): o is ClaimOption => o !== undefined),
  );
  const colorOf = (o: ClaimOption): string => SERIES[compared.indexOf(o) % SERIES.length];
  const yearAt = (o: ClaimOption, a: number): ClaimYear => o.years[Math.max(0, Math.min(o.years.length - 1, a - age))];
  const gain = (o: ClaimOption): number => o.expectedWealth - (earliest?.expectedWealth ?? 0);
  const gainScale = $derived(Math.max(1, ...(analysis?.options.map(o => Math.abs(gain(o))) ?? [1])));
  /** Claim ages whose weighted outcome is within 1% of the best one. */
  const closeCalls = $derived.by(() => {
    if (!analysis) return [];
    const top = Math.max(...analysis.options.map(o => o.expectedWealth));
    return analysis.options.filter(o => top - o.expectedWealth <= Math.abs(top) * 0.01).map(o => o.claimAge);
  });
  /** Money left if you live to `a` (for couples, averaged over your spouse's lifespan). */
  const leftAt = (o: ClaimOption, a: number): number => o.outcome[Math.max(0, Math.min(o.outcome.length - 1, a - age))];
  const chartAges = $derived(picked?.years.filter(y => y.age <= 100).map(y => y.age) ?? []);
  const markers = $derived(analysis ? [{ age: analysis.life.median, label: 'Median lifespan' }] : []);

  /** Ages at death grouped into runs with the same winning claim age. */
  const winners = $derived.by(() => {
    const out: Array<{ from: number; to: number; claimAge: number }> = [];
    for (const w of analysis?.bestByDeathAge ?? []) {
      if (w.age < 70 || w.age > 100) continue;
      const last = out[out.length - 1];
      if (last && last.claimAge === w.claimAge) last.to = w.age;
      else out.push({ from: w.age, to: w.age, claimAge: w.claimAge });
    }
    return out;
  });

  /** Monthly amounts the survivor keeps, assuming both had claimed and the survivor is past full retirement age. */
  const survivorOf = (o: ClaimOption): { spouse: number; you: number } => ({
    spouse: Math.max(o.couple?.spouseOwn ?? 0, o.survivorMonthly),
    you: Math.max(o.monthly, survivorBenefit(base.spouseSSMonthlyAtFRA, spouseClaim, base.spouseSSFRA)),
  });

  interface Row { label: string; value: (o: ClaimOption) => string }
  const rows = $derived<Row[]>([
    { label: 'Monthly benefit (today\'s $)', value: o => usd(o.monthly) },
    { label: `Total Social Security by age ${liveTo}`, value: o => usd(yearAt(o, liveTo).cumulativeSS) },
    { label: 'Withdrawn from savings before 70', value: o => usd(o.years.filter(y => y.age < 70).reduce((s, y) => s + y.savingsDraw, 0)) },
    { label: 'Savings left at 70', value: o => usd(yearAt(o, 70).savings) },
    { label: `Required distributions by ${liveTo}`, value: o => usd(yearAt(o, liveTo).cumulativeRMD) },
    { label: `Income tax by ${liveTo}`, value: o => usd(yearAt(o, liveTo).cumulativeTax) },
    { label: `Medicare IRMAA surcharges by ${liveTo}`, value: o => usd(yearAt(o, liveTo).cumulativeIRMAA) },
    ...(base.includeACA ? [{ label: 'Marketplace premiums after credits', value: (o: ClaimOption) => usd(yearAt(o, liveTo).cumulativeACA) }] : []),
    { label: 'Money runs short at age', value: o => (o.depletionAge === null ? 'Never' : String(o.depletionAge)) },
    { label: `Left to heirs if you live to ${liveTo}`, value: o => usd(leftAt(o, liveTo)) },
    { label: 'Left to heirs, weighted by lifespan', value: o => usd(o.expectedWealth) },
    ...(couple ? [
      { label: 'Your spousal top-up (monthly)', value: (o: ClaimOption) => usd(o.couple?.yourTopUp ?? 0) },
      { label: 'Spouse\'s own benefit (monthly)', value: (o: ClaimOption) => usd(o.couple?.spouseOwn ?? 0) },
      { label: 'Spouse\'s spousal top-up (monthly)', value: (o: ClaimOption) => usd(o.couple?.spouseTopUp ?? 0) },
      { label: 'Household benefit once both claim (monthly)', value: (o: ClaimOption) => usd(o.couple?.household ?? 0) },
      { label: 'Spouse\'s monthly if you die first', value: (o: ClaimOption) => usd(survivorOf(o).spouse) },
      { label: 'Your monthly if your spouse dies first', value: (o: ClaimOption) => usd(survivorOf(o).you) },
    ] : []),
  ]);

  const tradeoffs = $derived.by(() => {
    if (!picked || !earliest) return [];
    const out: Array<{ good: boolean; text: string }> = [];
    const other = picked === earliest ? option(lastAge) : earliest;
    if (!other || other === picked) return out;
    const vs = `than claiming at ${other.claimAge}`;
    const dm = picked.monthly - other.monthly;
    out.push({ good: dm > 0, text: `${usd(Math.abs(dm))} a month ${dm > 0 ? 'more' : 'less'} for life ${vs}, adjusted for inflation each year.` });
    const ds = yearAt(picked, 70).savings - yearAt(other, 70).savings;
    out.push({ good: ds > 0, text: `${usd(Math.abs(ds))} ${ds > 0 ? 'more' : 'less'} left in savings at 70 ${vs}${ds < 0 ? ', so more rides on your benefit and less on markets' : ''}.` });
    const dr = yearAt(picked, liveTo).cumulativeRMD - yearAt(other, liveTo).cumulativeRMD;
    if (Math.abs(dr) > 1000) out.push({ good: dr < 0, text: `${usd(Math.abs(dr))} ${dr > 0 ? 'more' : 'less'} in required distributions by ${liveTo} (they start at ${rmdAge}), which ${dr > 0 ? 'adds taxable income' : 'lowers taxable income'}.` });
    const dt = yearAt(picked, liveTo).cumulativeTax + yearAt(picked, liveTo).cumulativeIRMAA - yearAt(other, liveTo).cumulativeTax - yearAt(other, liveTo).cumulativeIRMAA;
    if (Math.abs(dt) > 1000) out.push({ good: dt < 0, text: `${usd(Math.abs(dt))} ${dt > 0 ? 'more' : 'less'} income tax and Medicare surcharges by ${liveTo}.` });
    const [later, sooner] = picked.claimAge > other.claimAge ? [picked, other] : [other, picked];
    const even = breakEvenAge(later, sooner, analysis?.life.deaths.map(d => d.age) ?? []);
    out.push({
      good: even !== null && even <= liveTo ? later === picked : later !== picked,
      text: even === null
        ? `Under these assumptions claiming at ${later.claimAge} does not cross over claiming at ${sooner.claimAge}.`
        : `Claiming at ${later.claimAge} pulls ahead of ${sooner.claimAge} only if you live past ${even}.`,
    });
    return out;
  });
</script>

<div class="space-y-4">
  <div class="card">
    <h1 class="text-xl font-semibold">When should you claim Social Security?</h1>
    <p class="text-sm text-slate-600 mt-1">
      Each claim age from 62 to 70 is run through your whole plan: spending, savings withdrawals, market returns, taxes,
      required distributions and life expectancy. All amounts are in today's dollars.
    </p>
  </div>

  {#if married || !hasBenefit || $activeProfile.plan.annualSpending <= 0}
    <div class="card space-y-3 {ready && $activeProfile.plan.annualSpending > 0 ? '' : 'border-amber-300 bg-amber-50'}">
      <h2 class="h-section">{married ? 'Your household' : 'Two numbers are needed'}</h2>
      <p class="text-sm">These are saved to your tax profile.</p>
      <div class="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
        <Num label="Your own Social Security at full retirement age (monthly)" bind:value={$activeProfile.benefits.ssMonthlyAtFRA} help="From your ssa.gov statement." />
        {#if married}
          <Num label="Spouse birth year" kind="int" min={0} max={2010} bind:value={$activeProfile.household.spouseBirthYear}
            help={couple ? `Age ${saved.spouseAge}` : 'Needed to work out spousal benefits.'} />
          {#if !$activeProfile.benefits.spouseNoWorkRecord}
            <Num label="Spouse's own benefit at full retirement age (monthly)" bind:value={$activeProfile.benefits.spouseSSMonthlyAtFRA} help="From their ssa.gov statement." />
          {/if}
          <Pick label="Spouse's sex" bind:value={$activeProfile.household.spouseSex} options={SEX_OPTIONS} />
          <Pick label="Spouse's health vs. others their age" bind:value={$activeProfile.household.spouseLongevityOutlook} options={OUTLOOK_OPTIONS} />
        {/if}
        <Num label="Annual spending (today's $)" bind:value={$activeProfile.plan.annualSpending} />
      </div>
      {#if married}
        <Toggle label="My spouse has no Social Security of their own" bind:checked={$activeProfile.benefits.spouseNoWorkRecord}
          help="They collect spousal and survivor benefits on your record." />
      {/if}
    </div>
  {/if}

  {#if ages.length === 0}
    <p class="card text-slate-600">You are past 70, so there is no claim age left to choose. Claim now if you have not.</p>
  {:else if !$rulesStore}
    <p class="card text-slate-600">Loading tax rules…</p>
  {:else if analysis && picked && earliest}
    {#if $activeProfile.income.socialSecurityReceived > 0}
      <p class="card border-amber-300 bg-amber-50 text-sm">Your profile shows benefits already being received. This comparison assumes you have not claimed yet.</p>
    {/if}

    <div class="card space-y-4">
      <div>
        <label for="ss-claim" class="flex items-baseline justify-between gap-2">
          <span class="h-section">Claim at age {claim}</span>
          <span class="text-xs text-slate-500">Full retirement age {fraLabel(base.ssFRA ?? 67)}</span>
        </label>
        <input id="ss-claim" type="range" class="w-full accent-teal-700" min={ages[0]} max={lastAge} step="1"
          value={claim} disabled={ages.length === 1} oninput={e => (claimPick = Number(e.currentTarget.value))} />
        <div class="flex justify-between text-xs text-slate-500"><span>{ages[0]}</span><span>{lastAge}</span></div>
      </div>
      {#if spouseAges.length}
        <div>
          <label for="ss-spouse" class="h-section block">{noRecord ? 'Spouse files for the spousal benefit' : 'Spouse claims'} at age {spouseClaim}</label>
          <input id="ss-spouse" type="range" class="w-full accent-teal-700" min={spouseAges[0]} max={spouseAges[spouseAges.length - 1]} step="1"
            value={spouseClaim} disabled={spouseAges.length === 1} oninput={e => (spousePick = Number(e.currentTarget.value))} />
          <div class="flex justify-between text-xs text-slate-500"><span>{spouseAges[0]}</span><span>{spouseAges[spouseAges.length - 1]}</span></div>
          {#if noRecord}<p class="text-xs text-slate-500">With no work record, waiting past full retirement age adds nothing, so the slider stops there. Payments start only once you have filed.</p>{/if}
        </div>
      {/if}
      <dl class="grid grid-cols-2 md:grid-cols-4 gap-3" aria-live="polite">
        <div><dt class="field-label">Monthly benefit</dt><dd class="text-3xl font-semibold text-teal-800">{usd(picked.monthly)}</dd></div>
        <div><dt class="field-label">Per year</dt><dd class="text-xl font-semibold">{usd(picked.monthly * 12)}</dd></div>
        <div><dt class="field-label">Share of full benefit</dt><dd class="text-xl font-semibold">{base.ssMonthlyAtFRA > 0 ? `${Math.round((picked.monthly / base.ssMonthlyAtFRA) * 100)}%` : '—'}</dd></div>
        <div><dt class="field-label">Weighted outcome vs {earliest.claimAge}</dt><dd class="text-xl font-semibold">{gain(picked) > 0 ? '+' : ''}{usd(gain(picked))}</dd></div>
      </dl>
      {#if picked.couple}
        <dl class="grid grid-cols-2 md:grid-cols-4 gap-3 border-t border-slate-100 pt-3">
          <div><dt class="field-label">Your spousal top-up</dt><dd class="text-xl font-semibold">{usd(picked.couple.yourTopUp)}</dd></div>
          <div><dt class="field-label">Spouse's own</dt><dd class="text-xl font-semibold">{usd(picked.couple.spouseOwn)}</dd></div>
          <div><dt class="field-label">{noRecord ? 'Spouse\'s spousal benefit' : 'Spouse\'s spousal top-up'}</dt><dd class="text-xl font-semibold">{usd(picked.couple.spouseTopUp)}</dd></div>
          <div><dt class="field-label">Household per month</dt><dd class="text-xl font-semibold text-teal-800">{usd(picked.couple.household)}</dd></div>
        </dl>
        <p class="text-xs text-slate-500">A spousal top-up starts only once you have both claimed.</p>
        <dl class="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
          <div><dt class="field-label">Spouse keeps if you die first</dt><dd class="text-xl font-semibold">{usd(survivorOf(picked).spouse)}</dd></div>
          <div><dt class="field-label">You keep if your spouse dies first</dt><dd class="text-xl font-semibold">{usd(survivorOf(picked).you)}</dd></div>
        </dl>
        <p class="text-xs text-slate-500">Monthly. The survivor keeps the larger benefit and the other one stops.</p>
      {/if}
      <div class="flex flex-wrap gap-2">
        {#if claim !== $activeProfile.benefits.ssClaimAge}
          <button class="btn-ghost" onclick={() => ($activeProfile.benefits.ssClaimAge = claim)}>Use {claim} in my plan (now {$activeProfile.benefits.ssClaimAge})</button>
        {/if}
        {#if spouseAges.length && spouseClaim !== $activeProfile.benefits.spouseSSClaimAge}
          <button class="btn-ghost" onclick={() => ($activeProfile.benefits.spouseSSClaimAge = spouseClaim)}>Use {spouseClaim} for my spouse (now {$activeProfile.benefits.spouseSSClaimAge})</button>
        {/if}
      </div>
    </div>

    <div class="grid lg:grid-cols-[320px_1fr] gap-4 items-start">
      <div class="card space-y-3">
        <h2 class="h-section">What if…</h2>
        <Num label="Annual spending (today's $)" bind:value={() => assumptions.annualSpending, v => (spendingOverride = v)} />
        <div>
          <label for="ss-returns" class="text-[13px] text-slate-700">Market returns vs. your profile: {returnShift > 0 ? '+' : ''}{(returnShift * 100).toFixed(1)}% a year</label>
          <input id="ss-returns" type="range" class="w-full accent-teal-700" min="-0.04" max="0.03" step="0.005" bind:value={returnShift} />
        </div>
        <div>
          <label for="ss-live" class="text-[13px] text-slate-700">Show results if I live to {liveTo}</label>
          <input id="ss-live" type="range" class="w-full accent-teal-700" min={Math.max(70, age)} max={MAX_AGE} step="1"
            value={liveTo} oninput={e => (livePick = Number(e.currentTarget.value))} />
          <p class="text-xs text-slate-500">
            Half of people like you reach {analysis.life.median}, one in four {analysis.life.oneInFour}, one in ten {analysis.life.oneInTen}.
            Set sex and health in your tax profile.
          </p>
          {#if analysis.spouseLife}
            <p class="text-xs text-slate-500">
              Half of people like your spouse reach {analysis.spouseLife.median}, one in four {analysis.spouseLife.oneInFour}.
            </p>
          {/if}
        </div>
        {#if couple}
          <Num label="Spending after one of you dies (share of today's)" kind="pct" min={0.3} max={1} bind:value={survivorPct} />
          <Pick label="Yearly detail shows" bind:value={view} options={[
            { value: 'both', label: 'Both of us living on' },
            { value: 'you', label: 'I die first' },
            { value: 'spouse', label: 'My spouse dies first' },
          ]} />
          {#if death}
            <div>
              <label for="ss-death" class="text-[13px] text-slate-700">{death.who === 'you' ? 'I die' : 'Spouse dies'} at age {death.age}</label>
              <input id="ss-death" type="range" class="w-full accent-teal-700" min={death.who === 'you' ? age : saved.spouseAge} max={100} step="1"
                value={death.age} oninput={e => (deathPick = Number(e.currentTarget.value))} />
            </div>
          {/if}
        {/if}
        <Num label="Heirs' tax rate on pre-tax money" kind="pct" min={0} max={0.5} bind:value={heirTaxRate} />
        <Toggle label={`Benefits cut ${TRUST_FUND_CUT * 100}% from ${TRUST_FUND_YEAR}`} bind:checked={trustFundCut}
          help="What the 2026 Trustees Report projects if Congress does nothing." />
        <Toggle label="Also run my Roth conversion plan" bind:checked={includeRoth} help="Uses the strategy saved on the Roth tab." />
        <button class="btn-ghost" onclick={() => { spendingOverride = null; returnShift = 0; trustFundCut = false; heirTaxRate = 0.22; includeRoth = false; livePick = null; spousePick = null; survivorPct = 0.75; view = 'both'; deathPick = 80; }}>Reset</button>
      </div>

      <div class="space-y-4 min-w-0">
        <div class="card">
          <h2 class="h-section">Best fit: claim at {analysis.bestClaimAge}</h2>
          <p class="text-sm text-slate-600 mt-1">
            Money left after spending, averaged over {couple ? 'how long each of you might live' : 'every age you might live to'}, compared with claiming at {earliest.claimAge}.
            Select a bar to explore it.
          </p>
          {#if closeCalls.length > 1}
            <p class="text-sm mt-2 rounded-lg bg-amber-50 border border-amber-300 p-2">
              <strong>Close call:</strong> claiming at {closeCalls.join(', ')} ends within 1% of each other. How long you expect to live
              and how much market risk you want should decide.
            </p>
          {/if}
          <div class="mt-3">
            {#each analysis.options as o (o.claimAge)}
              <button class="w-full grid grid-cols-[4.5rem_1fr_5rem] items-center gap-2 text-sm rounded-lg cursor-pointer {o.claimAge === claim ? 'bg-teal-50 font-semibold' : 'hover:bg-slate-50'}"
                aria-pressed={o.claimAge === claim} onclick={() => (claimPick = o.claimAge)}>
                <span class="text-left pl-1">Age {o.claimAge}{o.claimAge === analysis.bestClaimAge ? ' ★' : ''}</span>
                <span class="relative h-4">
                  <span class="absolute inset-y-0 left-1/2 w-px bg-slate-400"></span>
                  <span class="absolute inset-y-0 rounded" style:background={gain(o) >= 0 ? SERIES[0] : SERIES[1]}
                    style:left={`${gain(o) >= 0 ? 50 : 50 - (Math.abs(gain(o)) / gainScale) * 50}%`}
                    style:width={`${(Math.abs(gain(o)) / gainScale) * 50}%`}></span>
                </span>
                <span class="text-right tabular-nums pr-1">{gain(o) > 0 ? '+' : ''}{usdShort(gain(o))}</span>
              </button>
            {/each}
          </div>
          <h3 class="field-label mt-4">Winning claim age by how long you live</h3>
          <ul class="flex flex-wrap gap-2 text-sm">
            {#each winners as w (w.from)}
              <li class="chip border border-slate-200 px-3 py-1">
                {w.from === w.to ? `Age ${w.from}` : `Ages ${w.from}–${w.to}`}: <strong>claim at {w.claimAge}</strong>
              </li>
            {/each}
          </ul>
        </div>

        {#if spouseAges.length}
          <PairGrid {saved} rules={$rulesStore} {assumptions} {health} {startYear} {claim} {spouseClaim} onpick={(c, s) => { claimPick = c; spousePick = s; }} />
        {/if}

        {#if death}
          <p class="card border-amber-300 bg-amber-50 text-sm">
            The table, savings chart and income bars now show {death.who === 'you' ? 'you' : 'your spouse'} dying at {death.age}.
            From the next year the survivor files as single, spends {Math.round(survivorPct * 100)}% as much and keeps the larger benefit.
          </p>
        {/if}

        <div class="card">
          <h2 class="h-section">Tradeoffs of claiming at {claim}</h2>
          <ul class="mt-2 space-y-1 text-sm">
            {#each tradeoffs as t (t.text)}
              <li class="flex gap-2">
                <span class="font-semibold shrink-0 w-12 {t.good ? 'text-teal-800' : 'text-amber-700'}">{t.good ? '▲ Pro' : '▼ Con'}</span>
                <span>{t.text}</span>
              </li>
            {/each}
          </ul>
          <div class="overflow-x-auto mt-3">
            <table class="w-full text-sm tabular-nums">
              <thead>
                <tr>
                  <th class="text-left py-1 pr-3 font-medium text-slate-500">Claim at</th>
                  {#each compared as o (o.claimAge)}
                    <th class="text-right py-1 px-2 {o === picked ? 'bg-teal-50' : ''}">{o.claimAge}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each rows as r (r.label)}
                  <tr class="border-t border-slate-100">
                    <th class="text-left py-1 pr-3 font-normal">{r.label}</th>
                    {#each compared as o (o.claimAge)}
                      <td class="text-right py-1 px-2 {o === picked ? 'bg-teal-50 font-semibold' : ''}">{r.value(o)}</td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2 class="h-section">What you leave, by age at death</h2>
          <p class="text-sm text-slate-600 mt-1">
            Savings after heirs' tax, by how long you live{couple ? ', measured when the second of you dies and averaged over your spouse\'s lifespan' : ''}.
            Below zero is spending your savings could not cover.
          </p>
          <LineChart label="Money left to heirs by age at death for each claim age" {markers} ages={chartAges}
            lines={compared.map(o => ({ label: `Claim ${o.claimAge}`, color: colorOf(o), values: chartAges.map(a => leftAt(o, a)) }))} />
        </div>

        <div class="card">
          <h2 class="h-section">Savings balance over time</h2>
          <LineChart label="Savings balance by age for each claim age" {markers} ages={chartAges}
            lines={compared.map(o => ({ label: `Claim ${o.claimAge}`, color: colorOf(o), values: chartAges.map(a => yearAt(o, a).savings) }))} />
        </div>

        <div class="card">
          <h2 class="h-section">Where the money comes from, claiming at {claim}</h2>
          <p class="text-sm text-slate-600 mt-1">Required distributions begin at {rmdAge}. Cash left after spending and taxes is saved.</p>
          <IncomeBars years={picked.years.filter(y => y.age <= 100)} />
        </div>

        <StressPanel {base} rules={$rulesStore} {assumptions} deathAge={liveTo} {startYear} selected={claim} />

        <details class="card">
          <summary class="cursor-pointer text-sm font-medium text-teal-800">What this does and does not model</summary>
          <ul class="list-disc pl-5 text-sm text-slate-600 space-y-1 mt-2">
            <li>Life expectancy uses the CDC 2023 life tables; the health setting scales death rates and is a rough assumption.</li>
            <li>Claiming before full retirement age while working withholds benefits above the earnings limit and credits them back later. Household wages are treated as yours.</li>
            <li>Couples: spousal top-ups start once both have claimed. After a death the survivor keeps the larger benefit, files as single from the next year and inherits the accounts. Your lifespans are treated as independent.</li>
            <li>The survivor is assumed to claim the survivor benefit at once, or at 60; taking it later or switching between benefits can pay more. Your pension and wages end with you. Benefits for children and divorced spouses are not included.</li>
            <li>Claim ages are whole years, and 62 assumes a full year of benefits.</li>
            <li>A planning estimate, not advice. Confirm your figures at ssa.gov.</li>
          </ul>
        </details>
      </div>
    </div>
  {/if}
</div>
