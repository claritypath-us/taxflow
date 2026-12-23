/**
 * Build public/aca/ga.json: published Georgia marketplace prices, packed for the app.
 *
 * Refresh each fall, when Georgia Access posts the next year's files:
 *   1. Add the new year's RATE, PLAN and SA links (https://georgiaaccess.gov/public-use-files/) to FILES.
 *   2. Drop years older than the oldest supported tax year.
 *   3. Run `npm run rates`, then `npm test`.
 *   4. Add the year's poverty level and income-share table to src/lib/sim/subsidyRules.ts.
 *
 * Downloads are cached in node_modules/.cache/ga-rates.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csvParse } from 'd3';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'node_modules/.cache/ga-rates');
const OUT = path.join(ROOT, 'public/aca/ga.json');
const SITE = 'https://georgiaaccess.gov/wp-content/uploads/sites/4/';
const FILES = {
  2026: {
    RATE: '2026/09/RATE-PUF_20250926212630_2026.csv',
    PLAN: '2026/09/PLAN-PUF_20260828150221_2026.csv',
    SA: '2026/09/SA-PUF_20251205153240_2026.csv',
  },
  2027: {
    RATE: '2026/11/RATE-PUF_20261001161618_2027.csv',
    PLAN: '2026/11/PLAN-PUF_20261106095934_2027.csv',
    SA: '2026/11/SA-PUF_20261001161627_2027.csv',
  },
};
const COUNTY_CODES = 'https://www2.census.gov/geo/docs/reference/codes2020/cou/st13_ga_cou2020.txt';

/** Counties in each pricing area, from CMS "Georgia Geographic Rating Areas" (ga-gra). */
const AREAS = {
  1: 'Baker, Calhoun, Clay, Crisp, Dougherty, Lee, Mitchell, Randolph, Schley, Sumter, Terrell, Worth',
  2: 'Barrow, Clarke, Elbert, Greene, Jackson, Madison, Morgan, Oconee, Oglethorpe',
  3: 'Bartow, Butts, Cherokee, Clayton, Cobb, Coweta, DeKalb, Douglas, Fayette, Forsyth, Fulton, Gwinnett, Henry, Jasper, Lamar, Newton, Paulding, Pike, Rockdale, Spalding, Walton',
  4: 'Carroll, Haralson, Heard',
  5: 'Burke, Columbia, Emanuel, Glascock, Jefferson, Jenkins, Lincoln, McDuffie, Richmond, Taliaferro, Warren, Wilkes',
  6: 'Bacon, Brantley, Camden, Charlton, Glynn, McIntosh, Pierce, Ware, Wayne',
  7: 'Catoosa, Dade, Walker',
  8: 'Chattahoochee, Harris, Macon, Marion, Meriwether, Muscogee, Quitman, Stewart, Talbot, Taylor, Troup, Upson, Webster',
  9: 'Fannin, Murray, Whitfield',
  10: 'Banks, Dawson, Franklin, Habersham, Hall, Hart, Lumpkin, Rabun, Stephens, Towns, Union, White',
  11: 'Atkinson, Coffee, Jeff Davis, Johnson, Laurens, Montgomery, Telfair, Toombs, Treutlen, Wheeler',
  12: 'Bibb, Bleckley, Crawford, Dodge, Dooly, Houston, Jones, Monroe, Peach, Pulaski, Putnam, Twiggs, Wilcox',
  13: 'Chattooga, Floyd, Gilmer, Gordon, Pickens, Polk',
  14: 'Appling, Bryan, Bulloch, Candler, Chatham, Effingham, Evans, Liberty, Long, Screven, Tattnall',
  15: 'Ben Hill, Berrien, Brooks, Clinch, Colquitt, Cook, Decatur, Early, Echols, Grady, Irwin, Lanier, Lowndes, Miller, Seminole, Thomas, Tift, Turner',
  16: 'Baldwin, Hancock, Washington, Wilkinson',
};

/**
 * Download a file once and return its text.
 * @param {string} name Cache file name.
 * @param {string} url Source address.
 * @returns {Promise<string>} File contents without a byte-order mark.
 */
async function load(name, url) {
  const file = path.join(CACHE, name);
  if (!fs.existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(file, await res.text());
  }
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

/** Fail the build when a source file no longer looks the way this script expects. */
function check(ok, message) {
  if (!ok) throw new Error(message);
}

/**
 * Pack one year of prices.
 * @param {string} year Coverage year.
 * @param {Map<number, number[]>} ratios Collects price / age-21 price by age.
 * @returns {Promise<object>} Plans, prices and where each is sold.
 */
async function buildYear(year, ratios) {
  const [rateText, planText, saText] = await Promise.all(
    ['RATE', 'PLAN', 'SA'].map(k => load(`${k}-${year}.csv`, SITE + FILES[year][k])),
  );
  const plans = {};
  const used = new Set();
  for (const p of csvParse(planText)) {
    if (p.BusinessYear !== year || p.MarketCoverage !== 'Individual' || p.DentalOnlyPlan !== 'No') continue;
    // Off-exchange plans get no subsidy; catastrophic plans are for under-30s and get none either.
    if (/off the exchange/i.test(p.QHPNonQHPTypeId) || p.MetalLevel === 'Catastrophic') continue;
    const area = `${p.IssuerId}|${p.ServiceAreaId}`;
    const ehb = Number(p.EHBPercentTotalPremium || 1);
    check(ehb > 0.5 && ehb <= 1, `${p.StandardComponentId}: odd essential-benefit share ${p.EHBPercentTotalPremium}`);
    plans[p.StandardComponentId] ??= {
      name: p.PlanMarketingName.trim(), issuer: p.IssuerMarketPlaceMarketingName.trim(),
      metal: p.MetalLevel.replace('Expanded ', ''), ehb, area, rates: {},
    };
    used.add(area);
  }
  const byAge = new Map();
  for (const r of csvParse(rateText)) {
    const plan = plans[r.PlanId];
    if (!plan) continue;
    const area = Number(r.RatingAreaId.replace('Rating Area ', ''));
    const key = `${r.PlanId}|${area}`;
    if (!byAge.has(key)) byAge.set(key, {});
    byAge.get(key)[r.Age] = Number(r.IndividualRate);
    if (r.Age === '21') plan.rates[area] = Number(r.IndividualRate);
  }
  for (const ages of byAge.values()) {
    for (const [label, price] of Object.entries(ages)) {
      const age = label === '0-14' ? 14 : label === '64 and over' ? 64 : Number(label);
      if (!Number.isFinite(age) || !(ages['21'] > 0)) continue;
      if (!ratios.has(age)) ratios.set(age, []);
      ratios.get(age).push(price / ages['21']);
    }
  }
  /** Service area -> county code -> 1 (whole county) or the ZIP codes covered; '*' = whole state. */
  const areas = {};
  for (const s of csvParse(saText)) {
    const key = `${s.IssuerId}|${s.ServiceAreaId}`;
    if (!used.has(key) || s.MarketCoverage !== 'Individual' || s.DentalOnlyPlan !== 'No') continue;
    areas[key] ??= {};
    if (s.CoverEntireState === 'Yes') areas[key]['*'] = 1;
    else if (s.County) areas[key][s.County] = s.PartialCounty === 'Yes' ? s.ZipCodes.split(',').map(z => z.trim()).filter(Boolean) : 1;
  }
  for (const [id, p] of Object.entries(plans)) {
    check(areas[p.area], `${year} ${id}: no service area ${p.area}`);
    if (Object.keys(p.rates).length === 0) { console.warn(`${year} ${id}: no prices, skipped`); delete plans[id]; }
  }
  check(Object.keys(plans).length > 50, `${year}: only ${Object.keys(plans).length} plans`);
  return { plans, areas };
}

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const codes = new Map(
  (await load('counties.txt', COUNTY_CODES)).trim().split('\n').slice(1)
    .map(l => l.split('|')).map(c => [c[4].replace(/ County$/, ''), `${c[1]}${c[2]}`]),
);
const counties = Object.entries(AREAS)
  .flatMap(([area, names]) => names.split(', ').map(name => {
    check(codes.has(name), `Unknown county ${name}`);
    return { code: codes.get(name), name, area: Number(area) };
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
check(counties.length === 159 && new Set(counties.map(c => c.code)).size === 159, `Expected 159 counties, got ${counties.length}`);

const ratios = new Map();
const years = {};
for (const year of Object.keys(FILES)) years[year] = await buildYear(year, ratios);

// Every plan uses one legal age curve, so a price at 21 is enough to price any age.
const ageCurve = [];
for (let age = 0; age <= 64; age++) {
  const list = ratios.get(Math.max(14, age));
  check(list?.length, `No prices at age ${age}`);
  list.sort((a, b) => a - b);
  check(list[list.length - 1] - list[0] < 0.01, `Age ${age}: plans do not share one age curve (${list[0]} to ${list[list.length - 1]})`);
  ageCurve.push(Math.round(list[list.length >> 1] * 1000) / 1000);
}

fs.writeFileSync(OUT, JSON.stringify({ state: 'GA', source: 'https://georgiaaccess.gov/public-use-files/', counties, ageCurve, years }));
for (const [y, d] of Object.entries(years)) console.log(y, Object.keys(d.plans).length, 'plans');
console.log('age curve at 40, 60, 64:', ageCurve[40], ageCurve[60], ageCurve[64]);
console.log(`${OUT}: ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
