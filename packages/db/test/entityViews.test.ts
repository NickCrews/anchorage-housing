import { expect, it } from 'vitest';

import { Database } from '../src/database.ts';
import { placeSql } from '../src/entityViews.ts';

it.each([
  ['ANCHORAGE', 'AK', 'Anchorage, AK'],
  ['Anchorage', 'ak', 'Anchorage, AK'],
  [' eagle  river ', 'AK', 'Eagle River, AK'],
  ['APO', 'AP', 'APO, AP'],
  ['MCGRATH', 'AK', 'McGrath, AK'],
  [null, 'WA', 'WA'],
])('names the place %s, %s as %s', async (city, state, place) => {
  const db = await Database.open(':memory:');
  const lit = (v: string | null) => (v === null ? 'NULL::VARCHAR' : `'${v}'`);
  const named = await db.value(`SELECT ${placeSql('city', 'state')} AS place FROM (SELECT ${lit(city)} AS city, ${lit(state)} AS state)`);
  expect(named).toBe(place);
  db.close();
});
