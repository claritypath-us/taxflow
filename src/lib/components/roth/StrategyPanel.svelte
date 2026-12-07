<script lang="ts">
  import { activeProfile } from '../../stores/profiles';
  import { primaryAge } from '../../profile/adapters';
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

  /** Update the target bracket when in fill-bracket mode. */
  function setRate(v: string): void {
    const cur = $activeProfile.plans.rothStrategy;
    if (cur.mode === 'fill-bracket') cur.targetMarginalRate = Number(v);
    $activeProfile.plans.rothStrategy = cur;
  }
</script>

<section class="card space-y-3" aria-labelledby="sp-h">
  <h2 id="sp-h" class="h-section">Conversion strategy</h2>
  <Pick label="Strategy" bind:value={() => st.mode, setMode} options={MODES} />
  {#if st.mode === 'fill-bracket'}
    <div class="grid sm:grid-cols-2 gap-3">
      <Pick label="Convert up to the top of" bind:value={() => String(st.targetMarginalRate), setRate} options={RATES} />
      <Num label="Yearly cap (0 = none)" bind:value={st.annualCap} />
      <Num label="Start age" kind="int" min={40} max={90} bind:value={st.startAge} />
      <Num label="End age" kind="int" min={40} max={90} bind:value={st.endAge} />
    </div>
    {#if $activeProfile.health.coverage === 'marketplace'}
      <Toggle label="Stay under the ACA subsidy cliff before 65" bind:checked={() => st.avoidACACliff !== false, (v) => (st.avoidACACliff = v)} help="Only applies in years you are under the cliff before converting." />
    {/if}
    <Toggle label="Stay under the first IRMAA tier" bind:checked={() => st.avoidIRMAA !== false, (v) => (st.avoidIRMAA = v)} help="Keeps conversions from raising Medicare premiums two years later." />
  {:else if st.mode === 'fixed-annual'}
    <div class="grid sm:grid-cols-2 gap-3">
      <Num label="Convert per year" bind:value={st.amount} />
      <span></span>
      <Num label="Start age" kind="int" min={40} max={90} bind:value={st.startAge} />
      <Num label="End age" kind="int" min={40} max={90} bind:value={st.endAge} />
    </div>
    <PerYearConversionEditor />
  {:else if st.mode === 'custom'}
    <PerYearConversionEditor />
  {/if}
  <p class="text-xs text-slate-500">
    The plan uses your profile for balances, income, state and health coverage. Conversions are taxed at federal and state rates, with Social Security taxation and IRMAA{$activeProfile.health.coverage === 'marketplace' ? ' and the ACA subsidy cliff' : ''} included.
  </p>
</section>
