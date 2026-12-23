<script lang="ts">
  /** When to claim Social Security: one grid of claim ages. */
  import { activeProfile } from '../../stores/profiles';
  import { rulesStore } from '../../stores/rules';
  import { healthRates } from '../../stores/healthRates';
  import { planStartYear, profileToScenario } from '../../profile/adapters';
  import { claimAges, isCouple, type ClaimAssumptions, type HouseholdHealth } from '../../sim/claimAnalysis';
  import ClaimGrid from '../ss/ClaimGrid.svelte';

  // Derive straight from the store: edits mutate the profile in place, so an
  // intermediate `$derived($activeProfile)` would never signal a change.
  const scenario = $derived(profileToScenario($activeProfile, $healthRates));
  const startYear = $derived(planStartYear($activeProfile));
  const couple = $derived(isCouple(scenario));
  const assumptions = $derived<ClaimAssumptions>({
    annualSpending: $activeProfile.plan.annualSpending,
    returnShift: 0, trustFundCut: false, heirTaxRate: 0.22, includeRoth: false,
  });
  const health = $derived<HouseholdHealth>({
    sex: $activeProfile.household.sex,
    outlook: $activeProfile.household.longevityOutlook,
    spouseSex: $activeProfile.household.spouseSex,
    spouseOutlook: $activeProfile.household.spouseLongevityOutlook,
  });

  /** What the tax profile still needs before the grid can be worked out. */
  const missing = $derived([
    ...(scenario.ssMonthlyAtFRA <= 0 && !(couple && scenario.spouseSSMonthlyAtFRA > 0) ? ['your Social Security at full retirement age'] : []),
    ...($activeProfile.household.filingStatus.startsWith('married') && !couple ? ['your spouse\'s birth year'] : []),
    ...($activeProfile.plan.annualSpending <= 0 ? ['your annual spending'] : []),
  ]);
</script>

<div class="space-y-4">
  <h1 class="text-xl font-semibold">When should you claim Social Security?</h1>

  {#if missing.length}
    <p class="card border-amber-300 bg-amber-50 text-sm">
      Add {missing.join(' and ')} in your <a class="underline" href="#/profile">tax profile</a>.
    </p>
  {:else if claimAges(scenario.currentAge).length === 0}
    <p class="card text-slate-600">You are past 70, so there is no claim age left to choose. Claim now if you have not.</p>
  {:else if !$rulesStore}
    <p class="card text-slate-600">Loading tax rules…</p>
  {:else}
    <ClaimGrid {scenario} rules={$rulesStore} {assumptions} {health} {startYear} />
  {/if}
</div>
