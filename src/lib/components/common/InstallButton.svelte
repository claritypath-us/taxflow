<script lang="ts">
  import { onMount } from 'svelte';

  interface InstallPromptEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  }

  let deferred = $state<InstallPromptEvent | null>(null);
  let installed = $state(false);
  let showHelp = $state(false);

  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

  onMount(() => {
    const before = (e: Event): void => { e.preventDefault(); deferred = e as InstallPromptEvent; };
    const done = (): void => { installed = true; deferred = null; };
    window.addEventListener('beforeinstallprompt', before);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', before);
      window.removeEventListener('appinstalled', done);
    };
  });

  async function install(): Promise<void> {
    if (deferred) {
      await deferred.prompt();
      await deferred.userChoice;
      deferred = null;
    } else {
      showHelp = !showHelp;
    }
  }
</script>

{#if !standalone && !installed}
  <div class="relative">
    <button class="btn bg-white/15 text-white border-white/30 hover:bg-white/25" onclick={install} aria-expanded={showHelp}>
      Install app
    </button>
    {#if showHelp}
      <div class="absolute right-0 mt-2 w-72 card text-sm text-slate-800 z-50 shadow-lg" role="dialog" aria-label="How to install">
        {#if ios}
          Tap the <strong>Share</strong> button in Safari, then <strong>Add to Home Screen</strong>.
        {:else}
          Use your browser menu: <strong>Install TaxFlow</strong> (Chrome / Edge) or <strong>Add to Home Screen</strong> (Android).
        {/if}
        <button class="btn-ghost w-full mt-2" onclick={() => (showHelp = false)}>Close</button>
      </div>
    {/if}
  </div>
{/if}
