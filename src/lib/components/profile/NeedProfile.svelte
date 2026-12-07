<script lang="ts">
  import { go } from '../../router';
  import { hasActive, activeProfile } from '../../stores/profiles';
  import { profileReady } from '../../profile/types';
  const open = $derived($hasActive);
  const ready = $derived(profileReady($activeProfile));
</script>

<div class="card max-w-xl mx-auto text-center space-y-3">
  <h1 class="text-xl font-semibold">{open && !ready ? 'Finish your profile first' : 'Open a profile first'}</h1>
  <p class="text-sm text-slate-600">
    {#if open && !ready}
      The optimizers need at least your birth year and filing status. Add them in step 1 of your tax profile.
    {:else}
      The optimizers read everything from your tax profile. Pick or create one to continue.
    {/if}
  </p>
  <button class="btn-primary" onclick={() => go('profile')}>Go to tax profile</button>
</div>
