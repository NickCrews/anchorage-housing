import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { Database } from '../src/database.ts';
import { placeSql } from '../src/entityViews.ts';
import { sqlText } from '../src/query.ts';

it.each([
  ['ANCHORAGE', 'AK', 'Anchorage, AK'],
  ['Anchorage', 'ak', 'Anchorage, AK'],
  [' eagle  river ', 'AK', 'Eagle River, AK'],
  ['APO', 'AP', 'APO, AP'],
  ['MCGRATH', 'AK', 'McGrath, AK'],
  [null, 'WA', 'WA'],
])('names the place %s, %s as %s', async (city, state, place) => {
  const db = await Database.open(':memory:');
  const text = (value: string | null) => sql`${value}::VARCHAR`;
  expect(await db.value(`SELECT ${sqlText(placeSql(text(city), text(state)))}`)).toBe(place);
  db.close();
});
