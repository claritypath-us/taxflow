import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import yaml from 'js-yaml';
import type { TaxRules } from './tax-core/types/taxRules';
import { simulatePath } from './sim/simulatePath';
import { fplFor } from './sim/aca';
import { blankProfile, normalizeProfile } from './profile/types';
import { profileFromTemplate } from './profile/fixtures';
import { profileToScenario } from './profile/adapters';
import { dbDeleteProfile, dbGetActiveId, dbListProfiles, dbPutProfile, dbSetActiveId } from './profile/db';

const rules = yaml.load(fs.readFileSync('public/tax-configs/tax-2026.yml', 'utf8')) as TaxRules;

describe('IndexedDB persistence', () => {
  it('saves, lists, updates and deletes profiles', async () => {
    const a = profileFromTemplate('retired-hnw', 'A');
    const b = blankProfile('B');
    await dbPutProfile(a);
    await dbPutProfile({ ...b, updatedAt: a.updatedAt + 10 });
    let list = await dbListProfiles();
    expect(list.map(p => p.name)).toEqual(['B', 'A']);
    await dbPutProfile({ ...a, name: 'A2', updatedAt: a.updatedAt + 20 });
    list = await dbListProfiles();
    expect(list[0].name).toBe('A2');
    await dbSetActiveId(a.id);
    expect(await dbGetActiveId()).toBe(a.id);
    await dbDeleteProfile(a.id);
    expect((await dbListProfiles()).length).toBe(1);
  });

  it('fills defaults when importing an older partial profile', () => {
    const p = normalizeProfile({ name: 'old', income: { wages: 5 } as never });
    expect(p.income.wages).toBe(5);
    expect(p.income.bonus).toBe(0);
    expect(p.plan.inflation.housing.weight).toBeGreaterThan(0);
  });
});

describe('ACA-aware Roth conversion', () => {
  it('keeps MAGI under the cliff before 65 when the household starts under it', () => {
    const p = profileFromTemplate('retired-hnw');
    p.income = { ...p.income, interest: 0, qualifiedDividends: 0, longTermGains: 0, taxExemptInterest: 0 };
    p.accounts.taxableInterestYield = 0.002;
    p.plan.annualSpending = 40000;
    p.accounts.taxableDividendYield = 0.002;
    const sc = profileToScenario(p);
    const path = simulatePath(sc, rules, { startYear: 2026 });
    const young = path.years.filter(y => y.age < 65 && y.conversion > 0);
    expect(young.length).toBeGreaterThan(0);
    for (const y of young) expect(y.magi).toBeLessThanOrEqual(fplFor(1, y.year, 0.0275) * 4 * 1.02 + 1);
  });
});
