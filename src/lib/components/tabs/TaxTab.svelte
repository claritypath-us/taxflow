<script lang="ts">
  import { activeProfile } from '../../stores/profiles';
  import { rulesStore } from '../../stores/rules';
  import { analyzeYear, buildInsights, magiBreakdown, compareStates, trueMarginalRate, whatIf, type WhatIf } from '../../analysis/taxYear';
  import { primaryAge } from '../../profile/adapters';
  import Waterfall from '../tax/Waterfall.svelte';
  import TaxStack from '../tax/TaxStack.svelte';
  import RateGauge from '../tax/RateGauge.svelte';
  import Overlays from '../tax/Overlays.svelte';

  const usd = (n: number): string => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString()}`;
  const pct = (n: number, d = 1): string => `${(n * 100).toFixed(d)}%`;

  const analysis = $derived($rulesStore ? analyzeYear($activeProfile, $rulesStore) : null);
  const insights = $derived($rulesStore ? buildInsights($activeProfile, $rulesStore) : []);
  const states = $derived($rulesStore ? compareStates($activeProfile, $rulesStore) : []);
  const magiLines = $derived(analysis ? magiBreakdown(analysis) : []);
  const trueMr = $derived($rulesStore ? trueMarginalRate($activeProfile, $rulesStore) : 0);

  let move = $state<Required<WhatIf>>({ pretax401k: 0, hsa: 0, ira: 0, charity: 0, longTermGains: 0, conversion: 0 });
  const SLIDERS: Array<{ key: keyof WhatIf; label: string; min: number; max: number; step: number }> = [
    { key: 'pretax401k', label: 'Extra pre-tax 401(k)', min: 0, max: 24500, step: 500 },
    { key: 'hsa', label: 'Extra HSA contribution', min: 0, max: 5000, step: 250 },
    { key: 'ira', label: 'Extra traditional IRA', min: 0, max: 8600, step: 250 },
    { key: 'charity', label: 'Extra charitable gifts', min: 0, max: 100000, step: 1000 },
    { key: 'longTermGains', label: 'Harvest gains (+) or losses (−)', min: -50000, max: 200000, step: 2500 },
    { key: 'conversion', label: 'Roth conversion', min: 0, max: 300000, step: 5000 },
  ];
  const sim = $derived($rulesStore ? whatIf($activeProfile, $rulesStore, move) : null);
  const anyMove = $derived(Object.values(move).some(v => v !== 0));
  const age = $derived(primaryAge($activeProfile));
</script>

{#if !analysis || !sim}
  <p class="card text-slate-600">Loading tax rules…</p>
{:else}
  {@const r = analysis.result}
  <div class="space-y-4">
    <div class="card">
      <h1 class="text-xl font-semibold">Optimizing your tax return · {$activeProfile.taxYear}</h1>
      <p class="text-sm text-slate-600 mt-1">Estimated from your profile. Not a filing: figures are planning-grade.</p>
      <dl class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Total tax{analysis.aca ? ' + health premium' : ''}</dt><dd class="text-2xl font-semibold tabular-nums">{usd(analysis.allInCost)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Effective rate</dt><dd class="text-2xl font-semibold tabular-nums">{pct(r.effectiveTotalRate)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Federal marginal</dt><dd class="text-2xl font-semibold tabular-nums">{pct(r.marginalRate, 0)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3" title="Cost of the next $10k of income including lost health-premium credit">
          <dt class="text-xs text-slate-500">True marginal (all-in)</dt>
          <dd class="text-2xl font-semibold tabular-nums {trueMr > r.marginalRate + 0.05 ? 'text-red-700' : ''}">{pct(trueMr, 0)}</dd>
        </div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">AGI / MAGI</dt><dd class="text-lg font-semibold tabular-nums">{usd(r.agi)} / {usd(r.magi)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Federal / state</dt><dd class="text-lg font-semibold tabular-nums">{usd(r.federalTax + (r.surtaxes['niit'] ?? 0))} / {usd(r.stateTax + r.subJurisdictionTax)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Deduction</dt><dd class="text-lg font-semibold">{r.deductionType === 'itemized' ? 'Itemized' : 'Standard'} · {usd(r.deductionAmount)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">{r.federalOwed >= 0 ? 'Owed (fed)' : 'Refund (fed)'}</dt><dd class="text-lg font-semibold tabular-nums">{usd(Math.abs(r.federalOwed))}</dd></div>
      </dl>
      {#if r.warnings.length}<div class="mt-3"><Overlays warnings={r.warnings} /></div>{/if}
    </div>

    {#if analysis.aca}
      <div class="card border-amber-300 bg-amber-50">
        <h2 class="h-section">Health insurance before Medicare (age {age})</h2>
        <p class="text-sm mt-1">
          Benchmark premium {usd(analysis.aca.benchmark)} · credit {usd(analysis.aca.subsidy)} · you pay <strong>{usd(analysis.aca.netPremium)}</strong>.
          {#if analysis.aca.cliffMagi > 0}
            The credit ends at MAGI {usd(analysis.aca.cliffMagi)};
            {analysis.aca.headroom >= 0 ? `you have ${usd(analysis.aca.headroom)} of room.` : `you are ${usd(-analysis.aca.headroom)} over.`}
          {/if}
        </p>
        {#if analysis.aca.cliffMagi > 0}
          {@const pctUsed = Math.min(130, (r.magi / analysis.aca.cliffMagi) * 100)}
          <div class="mt-3 h-3 rounded-full bg-amber-200 overflow-hidden" role="img" aria-label="MAGI versus subsidy cliff">
            <div class="h-full {pctUsed > 100 ? 'bg-red-600' : 'bg-teal-700'}" style="width:{Math.min(100, pctUsed)}%"></div>
          </div>
        {/if}
      </div>
    {/if}

    <details class="card" open={Boolean(analysis.aca)}>
      <summary class="h-section cursor-pointer flex items-center justify-between">MAGI build-up <span class="text-sm font-normal text-slate-500">{usd(r.magi)}</span></summary>
      <p class="text-sm text-slate-600 mt-2">MAGI for ACA and Medicare = AGI + tax-exempt interest + untaxed Social Security. Compare each bucket with your own worksheet.</p>
      <table class="w-full text-sm mt-3">
        <tbody>
          {#each magiLines as ln (ln.label)}
            <tr class="border-b border-slate-100 {ln.kind === 'total' ? 'font-semibold bg-slate-50' : ''}">
              <td class="py-2 pr-3">{ln.label}</td>
              <td class="py-2 text-right tabular-nums {ln.amount < 0 ? 'text-teal-800' : ''}">{usd(ln.amount)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if r.capitalLossCarryforward > 0}
        <p class="text-sm mt-3 rounded-lg bg-slate-50 p-3">Capital loss carryforward to next year: <strong>{usd(r.capitalLossCarryforward)}</strong>. Use it next year against gains, or to offset a Roth conversion's gain harvesting.</p>
      {/if}
    </details>

    <div class="card">
      <h2 class="h-section">Opportunities</h2>
      {#if insights.length === 0}
        <p class="text-sm text-slate-600 mt-2">Nothing stands out. Try the what-if moves below.</p>
      {/if}
      <ul class="mt-3 space-y-3">
        {#each insights as i (i.id)}
          <li class="rounded-lg border p-3 {i.tone === 'warn' ? 'border-red-200 bg-red-50' : i.tone === 'good' ? 'border-teal-200 bg-teal-50' : 'border-slate-200 bg-slate-50'}">
            <div class="flex items-start justify-between gap-3">
              <h3 class="font-semibold text-slate-900">{i.title}</h3>
              {#if i.value > 0}<span class="chip bg-teal-700 text-white shrink-0">≈ {usd(i.value)}/yr</span>{/if}
            </div>
            <p class="text-sm text-slate-700 mt-1">{i.body}</p>
          </li>
        {/each}
      </ul>
    </div>

    <div class="card">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h2 class="h-section">What if…</h2>
        {#if anyMove}<button class="btn-ghost" onclick={() => (move = { pretax401k: 0, hsa: 0, ira: 0, charity: 0, longTermGains: 0, conversion: 0 })}>Reset</button>{/if}
      </div>
      <div class="grid md:grid-cols-2 gap-x-6 gap-y-2 mt-3">
        {#each SLIDERS as s (s.key)}
          <div>
            <div class="flex justify-between text-[13px]"><label for={`wi-${s.key}`}>{s.label}</label><span class="tabular-nums font-medium">{usd(move[s.key])}</span></div>
            <input id={`wi-${s.key}`} type="range" class="w-full accent-teal-700" min={s.min} max={s.max} step={s.step} bind:value={move[s.key]} />
          </div>
        {/each}
      </div>
      <dl class="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Income tax change</dt><dd class="text-lg font-semibold tabular-nums {sim.deltaTax > 0 ? 'text-red-700' : 'text-teal-800'}">{usd(sim.deltaTax)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">Health premium change</dt><dd class="text-lg font-semibold tabular-nums {sim.deltaPremium > 0 ? 'text-red-700' : 'text-teal-800'}">{usd(sim.deltaPremium)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">All-in change</dt><dd class="text-lg font-semibold tabular-nums {sim.deltaTotal > 0 ? 'text-red-700' : 'text-teal-800'}">{usd(sim.deltaTotal)}</dd></div>
        <div class="rounded-lg bg-slate-50 p-3"><dt class="text-xs text-slate-500">MAGI change</dt><dd class="text-lg font-semibold tabular-nums">{usd(sim.deltaMagi)}</dd></div>
      </dl>
      <p class="text-xs text-slate-500 mt-2">Contributions are assumed funded from savings, so wages do not change.</p>
    </div>

    <div class="grid lg:grid-cols-2 gap-4">
      <div class="card overflow-x-auto"><h2 class="h-section mb-2">Where your income goes</h2><Waterfall result={r} /></div>
      <div class="card overflow-x-auto"><h2 class="h-section mb-2">Bracket stack</h2><TaxStack result={r} /></div>
      <div class="card grid grid-cols-2 gap-4"><RateGauge label="Effective total" rate={r.effectiveTotalRate} /><RateGauge label="Federal marginal" rate={r.marginalRate} /></div>
    </div>

    <div class="card">
      <h2 class="h-section">Does your state matter?</h2>
      <p class="text-sm text-slate-600 mt-1">Same income taxed by each modeled state (includes retirement-income exclusions and Social Security exemptions).</p>
      <div class="overflow-x-auto mt-3">
        <table class="w-full text-sm">
          <thead><tr class="text-left text-slate-500 border-b"><th class="py-2 pr-3">State</th><th class="py-2 pr-3 text-right">State tax</th><th class="py-2 text-right">vs. now</th></tr></thead>
          <tbody>
            {#each states as s (s.code)}
              <tr class="border-b border-slate-100 {s.code === $activeProfile.household.state ? 'bg-teal-50 font-semibold' : ''}">
                <td class="py-2 pr-3">{s.code}</td>
                <td class="py-2 pr-3 text-right tabular-nums">{usd(s.tax)}</td>
                <td class="py-2 text-right tabular-nums {s.savingVsCurrent > 0 ? 'text-teal-800' : ''}">{s.code === $activeProfile.household.state ? 'current' : s.savingVsCurrent > 0 ? `save ${usd(s.savingVsCurrent)}` : usd(-s.savingVsCurrent) + ' more'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="text-xs text-slate-500 mt-2">Ignores property, sales and estate taxes, which can outweigh income tax.</p>
    </div>
  </div>
{/if}
