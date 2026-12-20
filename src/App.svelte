<script lang="ts">
  import { onMount } from 'svelte';
  import { route, go, ROUTES } from './lib/router';
  import { activeProfile, hasActive, initProfiles, profilesReady, profileList, switchProfile, closeProfile, saveState } from './lib/stores/profiles';
  import { profileReady } from './lib/profile/types';
  import { loadRules, rulesError } from './lib/stores/rules';
  import { primaryAge } from './lib/profile/adapters';
  import ProfilePicker from './lib/components/profile/ProfilePicker.svelte';
  import NeedProfile from './lib/components/profile/NeedProfile.svelte';
  import ProfileTab from './lib/components/profile/ProfileTab.svelte';
  import TaxTab from './lib/components/tabs/TaxTab.svelte';
  import RothTab from './lib/components/tabs/RothTab.svelte';
  import PortfolioTab from './lib/components/tabs/PortfolioTab.svelte';
  import SocialSecurityTab from './lib/components/tabs/SocialSecurityTab.svelte';
  import InstallButton from './lib/components/common/InstallButton.svelte';

  const FILING: Record<string, string> = {
    single: 'Single', married_filing_jointly: 'MFJ', married_filing_separately: 'MFS', head_of_household: 'HoH',
  };

  onMount(() => { void initProfiles(); });

  // Load the rules file that matches the active profile's tax year.
  $effect(() => { if ($profilesReady && $hasActive) void loadRules($activeProfile.taxYear); });
  const ready = $derived($hasActive && profileReady($activeProfile));
</script>

<div class="min-h-dvh flex flex-col">
  <header class="bg-teal-800 text-white sticky top-0 z-40 pt-[env(safe-area-inset-top)] no-print">
    <div class="max-w-6xl mx-auto px-3 md:px-4 py-2 flex items-center gap-2 md:gap-4">
      <a href="#/profile" class="flex items-center gap-2 shrink-0" aria-label="TAXFLOW home">
        <img src={`${import.meta.env.BASE_URL}brand/emblem.png`} alt="" width="36" height="36" class="rounded-full bg-[#eefff6]" />
        <span class="leading-tight">
          <span class="block font-bold text-lg tracking-wide">TAXFLOW</span>
          <span class="hidden sm:block text-[10px] uppercase tracking-widest opacity-75 -mt-0.5">by ClarityPath</span>
        </span>
      </a>

      <nav class="hidden xl:flex gap-1 ml-2" aria-label="Main">
        {#each ROUTES as r (r.id)}
          <a href={`#/${r.id}`} aria-current={$route === r.id ? 'page' : undefined}
            class="px-3 min-h-11 inline-flex items-center whitespace-nowrap rounded-lg text-sm font-medium {$route === r.id ? 'bg-white text-teal-900' : 'hover:bg-white/15'}">{r.label}</a>
        {/each}
      </nav>

      <div class="flex-1"></div>
      {#if $profilesReady && $hasActive}
        <label class="sr-only" for="hdr-profile">Active profile</label>
        <select id="hdr-profile" class="bg-white/15 text-white border border-white/30 rounded-lg px-2 min-w-0 max-w-40 md:max-w-60 text-sm"
          value={$activeProfile.id} onchange={(e) => e.currentTarget.value === '' ? closeProfile() : switchProfile(e.currentTarget.value)}>
          {#each $profileList as p (p.id)}<option class="text-slate-900" value={p.id}>{p.name}</option>{/each}
          <option class="text-slate-900" value="">Close profile…</option>
        </select>
        <span class="hidden sm:inline text-xs opacity-80 w-16 text-right" aria-live="polite">{$saveState === 'saving' ? 'Saving…' : $saveState === 'error' ? 'Save failed' : 'Saved'}</span>
      {/if}
      <InstallButton />
    </div>
    {#if $profilesReady && $hasActive && $route !== 'profile'}
      <div class="bg-teal-900/60 text-xs">
        <div class="max-w-6xl mx-auto px-3 md:px-4 py-1.5 flex flex-wrap gap-x-3 items-center">
          <span>Using <strong>{$activeProfile.name}</strong></span>
          <span>Age {primaryAge($activeProfile)}</span>
          <span>{FILING[$activeProfile.household.filingStatus]}</span>
          <span>{$activeProfile.household.state === 'none' ? 'No state' : $activeProfile.household.state}</span>
          <span>{$activeProfile.taxYear} rules</span>
          <button class="underline min-h-11 px-1" onclick={() => go('profile')}>Edit profile</button>
        </div>
      </div>
    {/if}
  </header>

  <main class="flex-1 max-w-6xl w-full mx-auto px-3 md:px-4 py-4 pb-28 xl:pb-8">
    {#if $rulesError}
      <div class="card border-red-300 bg-red-50 text-red-800" role="alert">Failed to load tax rules: {$rulesError}</div>
    {:else if !$profilesReady}
      <p class="card text-slate-600">Opening your saved profiles…</p>
    {:else if !$hasActive}
      {#if $route === 'profile'}<ProfilePicker />{:else}<NeedProfile />{/if}
    {:else if $route === 'profile'}
      <ProfileTab />
    {:else if !ready}
      <NeedProfile />
    {:else if $route === 'returns'}
      <TaxTab />
    {:else if $route === 'social-security'}
      <SocialSecurityTab />
    {:else if $route === 'roth'}
      <RothTab />
    {:else}
      <PortfolioTab />
    {/if}

    <footer class="text-xs text-slate-500 mt-8 space-y-1">
      <p>TAXFLOW is a planning and optimization tool, not a tax-filing or advice service. Estimates use simplified rules; confirm decisions with a tax professional.</p>
      <p class="flex items-center gap-2">
        <img src={`${import.meta.env.BASE_URL}brand/claritypath-logo.png`} alt="ClarityPath, LLC" class="h-12 w-auto" />
        <span>TAXFLOW by ClarityPath. Your profiles stay in this browser on this device.</span>
      </p>
    </footer>
  </main>

  <nav class="xl:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 grid grid-cols-5 z-40 pb-[env(safe-area-inset-bottom)] no-print" aria-label="Main">
    {#each ROUTES as r (r.id)}
      <a href={`#/${r.id}`} aria-current={$route === r.id ? 'page' : undefined}
        class="flex flex-col items-center justify-center min-h-14 text-xs {$route === r.id ? 'text-teal-800 font-semibold bg-teal-50' : 'text-slate-600'}">
        <span aria-hidden="true" class="text-lg leading-none">{r.icon}</span>{r.short}
      </a>
    {/each}
  </nav>
</div>
