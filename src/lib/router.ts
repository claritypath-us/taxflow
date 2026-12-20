import { readable } from 'svelte/store';

/** The top-level screens, in the order a user should visit them. */
export type Route = 'profile' | 'returns' | 'social-security' | 'roth' | 'portfolio';
export const ROUTES: Array<{ id: Route; label: string; short: string; icon: string }> = [
  { id: 'profile', label: 'Tax profile', short: 'Profile', icon: '👤' },
  { id: 'returns', label: 'Tax returns', short: 'Returns', icon: '🧾' },
  { id: 'social-security', label: 'Social Security', short: 'Soc. Sec.', icon: '🏛️' },
  { id: 'roth', label: 'Roth conversions', short: 'Roth', icon: '🔄' },
  { id: 'portfolio', label: 'Portfolio', short: 'Portfolio', icon: '📈' },
];

/** Parse `#/roth` style hashes; unknown hashes fall back to the profile. */
function parse(): Route {
  const id = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] as Route;
  return ROUTES.some(r => r.id === id) ? id : 'profile';
}

/** Current route, driven by the URL hash so GitHub Pages needs no server fallback. */
export const route = readable<Route>(parse(), set => {
  const on = (): void => set(parse());
  window.addEventListener('hashchange', on);
  return () => window.removeEventListener('hashchange', on);
});

/** Navigate to a route. */
export function go(r: Route): void {
  location.hash = `#/${r}`;
}
