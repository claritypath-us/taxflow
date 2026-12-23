<script lang="ts">
  import { activeProfile } from '../../stores/profiles';
  import { healthRates, healthRatesError, loadHealthRates, LOOKUP_STATE } from '../../stores/healthRates';
  import { scenarioStore } from '../../stores/scenario';
  import { lookupPremium, MEDICARE_AGE, quotesReady } from '../../sim/healthPremium';
  import { benchmarkPlan, localPlans, needsZip, rateYears } from '../../sim/marketplaceRates';
  import { usesLookup } from '../../profile/adapters';
  import Num from '../common/Num.svelte';
  import Pick from '../common/Pick.svelte';
  import Toggle from '../common/Toggle.svelte';

  // The form edits the profile in place, so read each field from the store: a derived
  // copy of an object would look unchanged and never update.
  const inGeorgia = $derived($activeProfile.household.state === LOOKUP_STATE);
  const lookup = $derived(usesLookup($activeProfile));
  const ready = $derived(quotesReady($activeProfile.health.quotes));
  const swapped = $derived($activeProfile.health.quotes.fullPremiumMonthly > 0 && $activeProfile.health.quotes.fullPremiumMonthly < $activeProfile.health.quotes.premiumMonthly);
  const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

  const county = $derived($activeProfile.health.choice.county);
  const zip = $derived($activeProfile.health.choice.zip);
  const planId = $derived($activeProfile.health.choice.planId);
  const askZip = $derived($healthRates != null && county !== '' && needsZip($healthRates, county));
  const located = $derived(county !== '' && (!askZip || zip.length === 5));
  /** Newest published coverage year: the one people are choosing a plan for. */
  const year = $derived($healthRates ? rateYears($healthRates).at(-1)! : 0);
  const plans = $derived($healthRates && located ? localPlans($healthRates, year, { county, zip, planId }) : []);
  const benchmark = $derived(benchmarkPlan(plans));

  /** Ages in the newest price year of the partners not yet on Medicare. */
  const ages = $derived(
    [$scenarioStore.currentAge, $scenarioStore.spouseAge].filter(a => a > 0)
      .map(a => a + year - $activeProfile.taxYear).filter(a => a < MEDICARE_AGE),
  );
  const weight = $derived($healthRates ? ages.reduce((t, a) => t + $healthRates.ageCurve[Math.max(0, a)], 0) : 0);
  const counties = $derived([{ value: '', label: 'Choose your county' }, ...($healthRates?.counties ?? []).map(c => ({ value: c.code, label: c.name }))]);
  const planOptions = $derived([
    { value: '', label: benchmark ? `Not sure: use the benchmark silver plan, ${usd(benchmark.price * weight)}` : 'Choose a plan' },
    ...plans.map(p => ({ value: p.id, label: `${usd(p.price * weight)} · ${p.metal} · ${p.issuer}: ${p.name}` })),
  ]);
  /** The saved plan is not sold at this address in the newest year. */
  const planGone = $derived(planId !== '' && plans.length > 0 && !plans.some(p => p.id === planId));

  /** What the household pays in the newest price year at a given income, per month. */
  const summary = $derived.by(() => {
    const l = $scenarioStore.healthLookup;
    if (!l || !ages.length) return null;
    const price = l.prices[l.prices.length - 1];
    const at = (magi: number): number => lookupPremium(l, price, ages, magi) / 12;
    const magi = $activeProfile.health.quotes.magi;
    return { year: price.year, limit: price.limit, full: at(price.limit + 1), under: at(price.limit), now: magi > 0 ? at(magi) : null, magi, subsidy: price.benchmark > 0 };
  });

  /** Change the address; the plan is kept only if it is still sold there. */
  function setPlace(changes: { county?: string; zip?: string }): void {
    $activeProfile.health.choice = { ...$activeProfile.health.choice, ...changes };
  }
</script>

<!-- Premiums before Medicare: published Georgia prices, or numbers the user types. -->
<div class="space-y-3">
  {#if inGeorgia}
    <div class="flex flex-wrap gap-2" role="group" aria-label="Where premiums come from">
      <button class={lookup ? 'btn-primary' : 'btn-ghost'} aria-pressed={lookup} onclick={() => ($activeProfile.health.source = 'lookup')}>Look up Georgia prices</button>
      <button class={lookup ? 'btn-ghost' : 'btn-primary'} aria-pressed={!lookup} onclick={() => ($activeProfile.health.source = 'typed')}>Type my own</button>
    </div>
  {:else}
    <p class="text-sm text-slate-600">Price lookup covers Georgia only. For other states, type the numbers from your marketplace account.</p>
  {/if}

  {#if lookup}
    {#if $healthRatesError}
      <p class="text-sm text-red-800">Prices could not be loaded ({$healthRatesError}). <button class="underline" onclick={loadHealthRates}>Try again</button></p>
    {:else if !$healthRates}
      <p class="text-sm text-slate-600">Loading prices…</p>
    {:else}
      <div class="grid sm:grid-cols-2 gap-3">
        <Pick label="County" bind:value={() => county, (v) => setPlace({ county: v })} options={counties} />
        {#if askZip}
          <div class="flex flex-col">
            <label for="health-zip" class="field-label normal-case tracking-normal text-[13px] text-slate-700">ZIP code</label>
            <input id="health-zip" class="input tabular-nums" inputmode="numeric" autocomplete="off" maxlength="5" value={zip}
              oninput={(e) => setPlace({ zip: e.currentTarget.value.replace(/\D/g, '').slice(0, 5) })} />
            <p class="text-xs text-slate-500 mt-1">Some insurers cover only part of this county.</p>
          </div>
        {/if}
      </div>
      {#if located}
        {#if ages.length}
          <Pick label={`Plan for ${year} (full price per month, age${ages.length > 1 ? 's' : ''} ${ages.join(' and ')})`} bind:value={$activeProfile.health.choice.planId} options={planOptions} />
        {/if}
        {#if planGone}<p class="text-sm text-amber-800">The plan you chose is not sold here in {year}. The benchmark plan or its earlier price is used instead.</p>{/if}
      {/if}
      <Num label="Your income now (MAGI)" bind:value={$activeProfile.health.quotes.magi} help="This year, before any Roth conversion. Leave at 0 to use the plan's own estimate." />
      {#if summary}
        <dl class="rounded-lg bg-slate-50 p-3 text-sm grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
          <dt class="col-span-2 font-semibold">{summary.year} premium per month</dt>
          {#if summary.now != null}<dt>At your income, {usd(summary.magi)}</dt><dd class="text-right">{usd(summary.now)}</dd>{/if}
          {#if summary.subsidy}<dt>At the income limit, {usd(summary.limit)}</dt><dd class="text-right">{usd(summary.under)}</dd>{/if}
          <dt>{summary.subsidy ? 'One dollar over the limit' : 'Full price'}</dt><dd class="text-right font-semibold">{usd(summary.full)}</dd>
        </dl>
        {#if !summary.subsidy}<p class="text-sm text-amber-800">Married couples filing separately generally cannot get the subsidy, so the full price is used.</p>{/if}
      {/if}
      <p class="text-xs text-slate-500">
        Prices published by <a class="underline" href={$healthRates.source} target="_blank" rel="noreferrer">Georgia Access</a>, for non-smokers. Children are counted in household size but not priced.
        The subsidy is worked out from federal rules; check it against your account. Your county and ZIP code stay on this device.
      </p>
    {/if}
  {:else}
    <p class="text-sm text-slate-600">Take these from your marketplace account, or try different incomes in its plan preview tool.</p>
    <div class="grid sm:grid-cols-2 gap-3">
      <Num label="Your income now (MAGI)" bind:value={$activeProfile.health.quotes.magi} help="This year, before any Roth conversion." />
      <Num label="Premium per month now" bind:value={$activeProfile.health.quotes.premiumMonthly} help="After the subsidy, everyone on the plan." />
      <Num label="Income where the subsidy ends" bind:value={$activeProfile.health.quotes.limitMagi} help="4 × the poverty level. For 2026 coverage: $62,600 for one person, $84,600 for two (higher in AK and HI)." />
      <Num label="Full price per month" bind:value={$activeProfile.health.quotes.fullPremiumMonthly} help="What you pay with no subsidy." />
    </div>
    {#if !ready}
      <p class="text-sm text-amber-800">
        {swapped ? 'The full price should be at least what you pay now.' : 'Fill in your income, the limit and the full price to include premiums in the plan.'}
      </p>
    {/if}
  {/if}
  <Toggle label="My annual spending already includes today's premium" bind:checked={$activeProfile.health.quotes.inSpending} />
</div>
