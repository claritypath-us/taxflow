import { get, writable } from 'svelte/store';
import { activeProfile } from './profiles';
import type { WhatIfLevers } from '../sim/whatIf';

/**
 * Sliders the user has moved away from the profile's values. Kept only for the
 * session and never saved; saving a plan writes the conversion strategy alone.
 */
export const whatIfEdits = writable<Partial<WhatIfLevers>>({});

let profileId = get(activeProfile).id;
activeProfile.subscribe(p => {
  if (p.id === profileId) return;
  profileId = p.id;
  whatIfEdits.set({});
});
