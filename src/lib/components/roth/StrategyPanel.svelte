<script lang="ts">
  import { activeProfile } from '../../stores/profiles';
  import { scenarioStore } from '../../stores/scenario';
  import { primaryAge } from '../../profile/adapters';
  import { hasHealthCosts } from '../../sim/healthPremium';
  import Num from '../common/Num.svelte';
  import Pick from '../common/Pick.svelte';
  import Toggle from '../common/Toggle.svelte';
  import PerYearConversionEditor from '../common/PerYearConversionEditor.svelte';
  import type { ConversionStrategy } from '../../types/scenario';

  const MODES = [
    { value: 'none', label: 'No conversions' },
    { value: 'fill-bracket', label: 'Fill a tax bracket each year' },
    { value: 'fixed-annual', label: 'Fixed dollars per year' },
    { value: 'custom', label: 'Custom per year' },
  ];
  const RATES = ['0.10', '0.12', '0.22', '0.24', '0.32', '0.35', '0.37'].map(v => ({
    value: v,
    label: `${Math.round(Number(v) * 100)}% bracket`,
  }));

  const age = $derived(primaryAge($activeProfile));
  const st = $derived($activeProfile.plans.rothStrategy);

  /** Switch strategy mode, carrying over the conversion window. */
  function setMode(mode: string): void {
    const cur = $activeProfile.plans.rothStrategy;
    const startAge = 'startAge' in cur ? cur.startAge : Math.max(age, 55);
    const endAge = 'endAge' in cur ? cur.endAge : 72;
    let next: ConversionStrategy;
    if (mode === 'fill-bracket') next = { mode, targetMarginalRate: 0.24, startAge, endAge, annualCap: 0, avoidIRMAA: true };
    else if (mode === 'fixed-annual') next = { mode, amount: 50000, startAge, endAge };
    else if (mode === 'custom') next = { mode, perAge: {} };
    else next = { mode: 'none' };
    $activeProfile.plans.rothStrategy = next;
  }

  /**
   * Write changed fields back to the profile as a new strategy object. Editing
   * the derived copy in place never reaches the store, so nothing recalculated.
   * @param changes Fields of the current strategy to replace.
   */
  function patch(changes: Record<string, number | boolean>): void {
    $activeProfile.plans.rothStrategy = { ...$activeProfile.plans.rothStrategy, ...changes } as ConversionStrategy;
  }

  const hasQuotes = $derived(hasHealthCosts($scenarioStore));

  /** Update the target bracket when in fill-bracket mode. */
  function setRate(v: string): void {
    patch({ targetMarginalRate: Number(v) });
  }
</script>

<section class="card space-y-3" aria-labelledby="sp-h">
  <h2 id="sp-h" class="h-section">Conversion strategy</h2>
  <Pick label="Strategy" bind:value={() => st.mode, setMode} options={MODES} />
  {#if st.mode === 'fill-bracket'}
    <div class="grid sm:grid-cols-2 gap-3">
      <Pick label="Convert up to the top of" bind:value={() => String(st.targetMarginalRate), setRate} options={RATES} />
      <Num label="Yearly cap (0 = none)" bind:value={() => st.annualCap, (v) => patch({ annualCap: v })} />
      <Num label="Start age" kind="int" min={40} max={90} bind:value={() => st.startAge, (v) => patch({ startAge: v })} />
      <Num label="End age" kind="int" min={40} max={90} bind:value={() => st.endAge, (v) => patch({ endAge: v })} />
    </div>
    <Toggle label="Don't raise the IRMAA tier" bind:checked={() => st.avoidIRMAA !== false, (v) => patch({ avoidIRMAA: v })} help="Keeps conversions from moving you into a higher Medicare surcharge tier two years later. If your other income is already above the first tier, conversions stay within the tier it puts you in." />
    {#if hasQuotes}
      <Toggle label="Keep my health subsidy" bind:checked={() => st.keepSubsidy !== false, (v) => patch({ keepSubsidy: v })} help="Until Medicare, converts only as much as keeps income under your subsidy limit." />
    {/if}
  {:else if st.mode === 'fixed-annual'}
    <div class="grid sm:grid-cols-2 gap-3">
      <Num label="Convert per year" bind:value={() => st.amount, (v) => patch({ amount: v })} />
      <span></span>
      <Num label="Start age" kind="int" min={40} max={90} bind:value={() => st.startAge, (v) => patch({ startAge: v })} />
      <Num label="End age" kind="int" min={40} max={90} bind:value={() => st.endAge, (v) => patch({ endAge: v })} />
    </div>
    {#if hasQuotes}
      <Toggle label="Keep my health subsidy" bind:checked={() => st.keepSubsidy === true, (v) => patch({ keepSubsidy: v })} help="Until Medicare, trims the amount in any year it would push income over your subsidy limit." />
    {/if}
    <PerYearConversionEditor />
  {:else if st.mode === 'custom'}
    <PerYearConversionEditor />
  {/if}
  <p class="text-xs text-slate-500">
    The plan uses your profile for balances, income, state and health coverage. Conversions are taxed at federal and state rates, with Social Security taxation and IRMAA included. {hasQuotes ? 'Health premiums before Medicare come from the health insurance section of your profile.' : 'Health premiums before Medicare are left out until you fill in your health insurance (What-if view or Tax profile, section 6).'}
  </p>
</section>
