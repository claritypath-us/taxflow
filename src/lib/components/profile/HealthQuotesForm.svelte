<script lang="ts">
  import { activeProfile } from '../../stores/profiles';
  import { quotesReady } from '../../sim/healthPremium';
  import Num from '../common/Num.svelte';
  import Toggle from '../common/Toggle.svelte';

  // The form edits the quotes in place, so read each field from the store: a derived
  // copy of the object would look unchanged and never update.
  const ready = $derived(quotesReady($activeProfile.health.quotes));
  const swapped = $derived($activeProfile.health.quotes.fullPremiumMonthly > 0 && $activeProfile.health.quotes.fullPremiumMonthly < $activeProfile.health.quotes.premiumMonthly);
</script>

<!-- The user's own marketplace quotes: the only source of pre-Medicare premiums in the app. -->
<div class="space-y-3">
  <p class="text-sm text-slate-600">
    Take these from your marketplace account, or try different incomes in its plan preview tool. TAXFLOW never guesses your premium.
  </p>
  <div class="grid sm:grid-cols-2 gap-3">
    <Num label="Your income now (MAGI)" bind:value={$activeProfile.health.quotes.magi} help="This year, before any Roth conversion." />
    <Num label="Premium per month now" bind:value={$activeProfile.health.quotes.premiumMonthly} help="After the subsidy, everyone on the plan." />
    <Num label="Income where the subsidy ends" bind:value={$activeProfile.health.quotes.limitMagi} help="4 × the poverty level. For 2026 coverage: $62,600 for one person, $84,600 for two (higher in AK and HI)." />
    <Num label="Full price per month" bind:value={$activeProfile.health.quotes.fullPremiumMonthly} help="What you pay with no subsidy." />
  </div>
  <Toggle label="My annual spending already includes today's premium" bind:checked={$activeProfile.health.quotes.inSpending} />
  {#if !ready}
    <p class="text-sm text-amber-800">
      {swapped
        ? 'The full price should be at least what you pay now.'
        : 'Fill in your income, the limit and the full price to include premiums in the plan.'}
    </p>
  {/if}
</div>
