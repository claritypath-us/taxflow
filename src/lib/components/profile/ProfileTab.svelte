<script lang="ts">
  import { activeProfile } from '../../stores/profiles';
  import { rulesStore } from '../../stores/rules';
  import { OUTLOOK_OPTIONS, SEX_OPTIONS } from '../../sim/longevity';
  import { primaryAge, spouseAge } from '../../profile/adapters';
  import { fraFor, fraLabel } from '../../sim/socialSecurity';
  import Num from '../common/Num.svelte';
  import Pick from '../common/Pick.svelte';
  import Toggle from '../common/Toggle.svelte';
  import Section from '../common/Section.svelte';
  import Grid from '../common/Grid.svelte';
  import ProfileManager from './ProfileManager.svelte';
  import type { AccountType } from '../../types/scenario';

  const FILING = [
    { value: 'single', label: 'Single' },
    { value: 'married_filing_jointly', label: 'Married filing jointly' },
    { value: 'married_filing_separately', label: 'Married filing separately' },
    { value: 'head_of_household', label: 'Head of household' },
  ];
  const STATE_NAMES: Record<string, string> = {
    NY: 'New York', GA: 'Georgia', IL: 'Illinois', CA: 'California', NJ: 'New Jersey', TX: 'Texas', FL: 'Florida',
  };
  const STATES = $derived([
    { value: 'none', label: 'Other / no state income tax' },
    ...Object.keys($rulesStore?.states ?? STATE_NAMES).map(c => ({ value: c, label: `${STATE_NAMES[c] ?? c} (${c})` })),
  ]);
  const SUBS = $derived(Object.keys($rulesStore?.states?.[$activeProfile.household.state]?.sub_jurisdictions ?? {}));
  const COVERAGE = [
    { value: 'employer', label: 'Employer plan' },
    { value: 'marketplace', label: 'Private / ACA marketplace (pre-Medicare)' },
    { value: 'medicare', label: 'Medicare' },
    { value: 'none', label: 'None / other' },
  ];
  const LAW = [
    { value: 'freeze-current', label: 'Current law continues (brackets indexed)' },
    { value: 'tcja-sunset', label: 'TCJA-style brackets sunset in 2026' },
  ];
  const ORDERS: Array<{ value: string; label: string; order: AccountType[] }> = [
    { value: 'a', label: 'Taxable → Pre-tax → Roth', order: ['taxable', 'taxDeferred', 'taxFree'] },
    { value: 'b', label: 'Pre-tax → Taxable → Roth', order: ['taxDeferred', 'taxable', 'taxFree'] },
    { value: 'c', label: 'Taxable → Roth → Pre-tax', order: ['taxable', 'taxFree', 'taxDeferred'] },
  ];
  const orderKey = $derived(ORDERS.find(o => o.order.join() === $activeProfile.accounts.withdrawalOrder.join())?.value ?? 'a');
  function setOrder(v: string): void {
    const o = ORDERS.find(x => x.value === v);
    if (o) $activeProfile.accounts.withdrawalOrder = o.order;
  }

  const hasSpouse = $derived($activeProfile.household.filingStatus === 'married_filing_jointly' || $activeProfile.household.spouseBirthYear > 0);
  const age = $derived(primaryAge($activeProfile));
  const weights = $derived(
    $activeProfile.plan.inflation.housing.weight + $activeProfile.plan.inflation.healthcare.weight +
    $activeProfile.plan.inflation.food.weight + $activeProfile.plan.inflation.transportation.weight,
  );
  const SECTIONS = ['Household', 'Income', 'Benefits', 'Accounts', 'Deductions', 'Health', 'Assumptions'];
</script>

<div class="space-y-4">
  <div class="card bg-teal-50 border-teal-200">
    <h1 class="text-xl font-semibold text-teal-900">Your tax profile</h1>
    <p class="text-sm text-teal-900/80 mt-1">
      Fill this in once, top to bottom. Every optimizer (tax returns, Social Security, Roth conversions) reads from it, so a change here updates all of them.
      This is a planning tool, not a filing app, so estimates are fine.
    </p>
    <nav class="flex gap-2 overflow-x-auto mt-3 -mx-1 px-1 pb-1" aria-label="Profile sections">
      {#each SECTIONS as s, i (s)}
        <a class="chip bg-white border border-teal-200 text-teal-900 whitespace-nowrap min-h-11 px-3 items-center" href={`#/profile`} onclick={(e) => { e.preventDefault(); const el = document.getElementById(`sec-${i + 1}`); if (el instanceof HTMLDetailsElement) el.open = true; el?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{i + 1}. {s}</a>
      {/each}
    </nav>
  </div>

  <ProfileManager />

  <Section n={1} id="sec-1" open title="Household & where you live" blurb="Filing status and state drive every calculation.">
    <Grid>
      <Pick label="Filing status" bind:value={$activeProfile.household.filingStatus} options={FILING} />
      <Num label="Your birth year" kind="int" min={1920} max={2010} bind:value={$activeProfile.household.birthYear} help={`Age ${age} in ${$activeProfile.taxYear}`} />
      {#if hasSpouse}
        <Num label="Spouse birth year (0 = none)" kind="int" min={0} max={2010} bind:value={$activeProfile.household.spouseBirthYear} help={spouseAge($activeProfile) ? `Age ${spouseAge($activeProfile)}` : ''} />
      {/if}
      <Pick label="State of residence" bind:value={$activeProfile.household.state} options={STATES} />
      {#if SUBS.length}
        <Pick label="City / locality" bind:value={$activeProfile.household.subJurisdiction}
          options={[{ value: 'none', label: 'None' }, ...SUBS.map(s => ({ value: s, label: s }))]} />
      {/if}
      <Pick label="State after you retire" bind:value={$activeProfile.household.retirementState} options={STATES} help="Moving states can change retirement-income tax." />
      <Num label="Children under 17" kind="int" min={0} max={12} bind:value={$activeProfile.household.dependents} />
      <Num label="Tax year" kind="int" min={2024} max={2026} bind:value={$activeProfile.taxYear} help="2024–2026 rules are bundled." />
      <Num label="Retire / retired at age" kind="int" min={40} max={80} bind:value={$activeProfile.household.retireAge} />
      <Num label="Your Social Security at full retirement age (monthly, optional)" bind:value={$activeProfile.benefits.ssMonthlyAtFRA}
        help={`From your ssa.gov statement, in today's dollars. Your full retirement age is ${fraLabel(fraFor($activeProfile.household.birthYear))}.`} />
      {#if hasSpouse && !$activeProfile.benefits.spouseNoWorkRecord}
        <Num label="Spouse's own Social Security at full retirement age (monthly, optional)" bind:value={$activeProfile.benefits.spouseSSMonthlyAtFRA}
          help="From their ssa.gov statement. Any spousal top-up is added automatically." />
      {/if}
      <Pick label="Sex (for life expectancy)" bind:value={$activeProfile.household.sex} options={SEX_OPTIONS} />
      <Pick label="Health vs. others your age" bind:value={$activeProfile.household.longevityOutlook} options={OUTLOOK_OPTIONS} />
      {#if hasSpouse}
        <Pick label="Spouse's sex" bind:value={$activeProfile.household.spouseSex} options={SEX_OPTIONS} />
        <Pick label="Spouse's health vs. others their age" bind:value={$activeProfile.household.spouseLongevityOutlook} options={OUTLOOK_OPTIONS} />
      {/if}
    </Grid>
    {#if hasSpouse}
      <Toggle label="My spouse has no Social Security of their own" bind:checked={$activeProfile.benefits.spouseNoWorkRecord}
        help="They collect spousal and survivor benefits on your record." />
    {/if}
    <Toggle label="I am already retired (no wages going forward)" bind:checked={$activeProfile.household.retired} />
  </Section>

  <Section n={2} id="sec-2" title="Income this year" blurb="Household totals for the tax year, before deductions.">
    <Grid>
      <Num label="Wages (W-2)" bind:value={$activeProfile.income.wages} />
      <Num label="Bonus / RSU vesting" bind:value={$activeProfile.income.bonus} />
      <Num label="Self-employment / business net" bind:value={$activeProfile.income.selfEmployment} />
      <Num label="Interest & non-qualified dividends" bind:value={$activeProfile.income.interest} />
      <Num label="Qualified dividends" bind:value={$activeProfile.income.qualifiedDividends} />
      <Num label="Realized short-term gains" bind:value={$activeProfile.income.shortTermGains} />
      <Num label="Realized short-term losses" bind:value={$activeProfile.income.shortTermLosses} help="Enter as a positive number. Include any prior-year short-term carryforward." />
      <Num label="Realized long-term gains" bind:value={$activeProfile.income.longTermGains} />
      <Num label="Realized long-term losses" bind:value={$activeProfile.income.longTermLosses} help="Enter as a positive number. Include any prior-year long-term carryforward." />
      <Num label="Net rental / royalty income" bind:value={$activeProfile.income.rental} />
      <Num label="Tax-exempt (muni) interest" bind:value={$activeProfile.income.taxExemptInterest} help="Not taxed, but counts toward MAGI, Social Security and ACA." />
      <Num label="Social Security received (gross)" bind:value={$activeProfile.income.socialSecurityReceived} help="Taxable part is computed; the untaxed part still counts toward ACA / IRMAA MAGI." />
      <Num label="Pension / annuity received" bind:value={$activeProfile.income.pension} />
      <Num label="IRA / 401(k) distributions" bind:value={$activeProfile.income.retirementDistributions} help="Taxable amount, excluding Roth conversions." />
      <Num label="Roth conversions this year" bind:value={$activeProfile.income.rothConversionsThisYear} />
    </Grid>
    <Toggle label="Exercised ISOs this year" bind:checked={$activeProfile.income.isoExercised} help="Can trigger the alternative minimum tax." />
    <Toggle label="Other AMT preference items" bind:checked={$activeProfile.income.amtPreferenceItems} />
  </Section>

  <Section n={3} id="sec-3" title="Future income & benefits" blurb="Used by the multi-year Roth plan.">
    <Grid>
      <Num label="Your claim age" kind="int" min={62} max={70} bind:value={$activeProfile.benefits.ssClaimAge} />
      {#if hasSpouse}
        <Num label="Spouse claim age" kind="int" min={62} max={70} bind:value={$activeProfile.benefits.spouseSSClaimAge} />
      {/if}
      <Num label="Cost-of-living adjustment" kind="pct" min={0} max={0.08} bind:value={$activeProfile.benefits.ssCOLA} />
      <Num label="Future pension (annual)" bind:value={$activeProfile.benefits.pensionAnnual} />
      <Num label="Pension starts at age" kind="int" min={40} max={80} bind:value={$activeProfile.benefits.pensionStartAge} />
      <Num label="Other passive income (annual)" bind:value={$activeProfile.benefits.otherPassiveIncome} help="Rental, royalties, annuities." />
      <Num label="…until age" kind="int" min={40} max={120} bind:value={$activeProfile.benefits.otherIncomeEndAge} />
    </Grid>
  </Section>

  <Section n={4} id="sec-4" title="Accounts & investments" blurb="Balances by tax treatment, contributions and expected returns.">
    <Grid>
      <Num label="Pre-tax (Traditional IRA / 401k)" bind:value={$activeProfile.accounts.taxDeferred} />
      <Num label="Roth (IRA / 401k)" bind:value={$activeProfile.accounts.roth} />
      <Num label="Taxable brokerage" bind:value={$activeProfile.accounts.taxable} />
      <Num label="Taxable cost basis" bind:value={$activeProfile.accounts.taxableBasis} help="Gain = balance − basis." />
      <Num label="Cash & savings" bind:value={$activeProfile.accounts.cash} />
      <Num label="HSA balance" bind:value={$activeProfile.accounts.hsaBalance} />
      <Num label="Taxable account interest yield" kind="pct" min={0} max={0.1} bind:value={$activeProfile.accounts.taxableInterestYield} help="Taxed every year." />
      <Num label="Taxable account qualified dividend yield" kind="pct" min={0} max={0.1} bind:value={$activeProfile.accounts.taxableDividendYield} />
      <Num label="Return: pre-tax" kind="pct" min={-0.05} max={0.15} bind:value={$activeProfile.accounts.returnTaxDeferred} />
      <Num label="Return: Roth" kind="pct" min={-0.05} max={0.15} bind:value={$activeProfile.accounts.returnRoth} />
      <Num label="Return: taxable" kind="pct" min={-0.05} max={0.15} bind:value={$activeProfile.accounts.returnTaxable} />
      <Pick label="Withdrawal order when you need cash" bind:value={() => orderKey, setOrder} options={ORDERS.map(o => ({ value: o.value, label: o.label }))}
        help="Used by the Roth plan." />
      <Num label="Traditional IRA contribution this year" bind:value={$activeProfile.accounts.iraContribution} />
      <Num label="Pre-tax 401(k) deferral this year" bind:value={$activeProfile.accounts.pretax401k} />
      <Num label="HSA contribution this year" bind:value={$activeProfile.accounts.hsaContribution} />
    </Grid>
    <Toggle label="Covered by a workplace retirement plan" bind:checked={$activeProfile.accounts.hasWorkplacePlan} help="Limits the IRA deduction at higher incomes." />
  </Section>

  <Section n={5} id="sec-5" title="Deductions, giving & withholding">
    <Grid>
      <Num label="Property & other local tax" bind:value={$activeProfile.deductions.propertyTax} help="State income tax is calculated for you; the SALT cap is applied." />
      <Num label="Mortgage interest" bind:value={$activeProfile.deductions.mortgageInterest} />
      <Num label="…ends at your age" kind="int" min={0} max={110} bind:value={$activeProfile.deductions.mortgageEndAge} />
      <Num label="Charitable giving per year" bind:value={$activeProfile.deductions.charity} />
      <Num label="Out-of-pocket medical" bind:value={$activeProfile.deductions.outOfPocketMedical} help="Deductible above 7.5% of AGI. Premiums are handled in step 6." />
      <Num label="Federal tax withheld / paid" bind:value={$activeProfile.deductions.federalWithheld} />
      <Num label="State tax withheld / paid" bind:value={$activeProfile.deductions.stateWithheld} />
    </Grid>
  </Section>

  <Section n={6} id="sec-6" title="Health insurance" blurb="Matters before Medicare: income decides your premium credit.">
    <Grid>
      <Pick label="Coverage today" bind:value={$activeProfile.health.coverage} options={COVERAGE} />
      {#if $activeProfile.health.coverage === 'marketplace'}
        <Num label="Benchmark annual premium (household)" bind:value={$activeProfile.health.annualPremium} help="Second-lowest-cost silver plan for your area, before any credit." />
        <Num label="Covered until age" kind="int" min={50} max={65} bind:value={$activeProfile.health.coveredUntilAge} />
      {/if}
    </Grid>
    {#if $activeProfile.health.coverage === 'marketplace'}
      <Toggle label="Assume enhanced premium credits are in force" bind:checked={$activeProfile.health.enhancedSubsidies}
        help="Off = the 400%-of-poverty cliff applies. Check current law; this changes a lot." />
      <Toggle label="Self-employed health insurance deduction applies" bind:checked={$activeProfile.health.selfEmployedHealthInsurance} />
    {/if}
  </Section>

  <Section n={7} id="sec-7" title="Spending & planning assumptions">
    <Grid>
      <Num label="Annual spending (today's $, excl. pre-65 premiums)" bind:value={$activeProfile.plan.annualSpending} />
      <Num label="Plan until age" kind="int" min={70} max={110} bind:value={$activeProfile.plan.planUntilAge} />
      <Num label="Discount rate for NPV" kind="pct" min={0} max={0.08} bind:value={$activeProfile.plan.discountRate} />
      <Pick label="Future tax law" bind:value={$activeProfile.plan.taxLawMode} options={LAW} />
      <Num label="Other net worth (home, business)" bind:value={$activeProfile.plan.otherNetWorth} help="Only for estate-tax exposure." />
    </Grid>
    <Toggle label="Model Medicare IRMAA surcharges" bind:checked={$activeProfile.plan.includeIRMAA} />
    <details class="mt-3">
      <summary class="cursor-pointer text-sm font-medium text-teal-800 flex items-center">Advanced: spending inflation by category</summary>
      <Grid>
        {#each ['housing', 'healthcare', 'food', 'transportation'] as const as cat (cat)}
          <Num label={`${cat[0].toUpperCase()}${cat.slice(1)} share of spending`} kind="pct" min={0} max={1} bind:value={$activeProfile.plan.inflation[cat].weight} />
          <Num label={`${cat[0].toUpperCase()}${cat.slice(1)} inflation`} kind="pct" min={0} max={0.15} bind:value={$activeProfile.plan.inflation[cat].rate} />
        {/each}
        <Num label="Everything else inflation" kind="pct" min={0} max={0.15} bind:value={$activeProfile.plan.inflation.otherRate} />
      </Grid>
      {#if weights > 1}<p class="text-sm text-red-700 mt-2">Category shares add to {(weights * 100).toFixed(0)}% — keep them at or under 100%.</p>{/if}
    </details>
  </Section>
</div>
