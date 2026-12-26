/** `linkage_coverage`, and the count of it each load keeps in `linkage_history`. */

import { rm } from 'node:fs/promises';

import { expect, it } from 'vitest';

import { propertyParcels, stateEntities } from '@anchorage-housing/db/schema';
import { todayUtc } from '@anchorage-housing/utils/dates';

import { loadNames } from '../src/load.ts';
import { id, link, openEmpty, person, relation, write } from './facts.ts';

it('counts links by a reviewer, by a rule and those left, once a day', async () => {
  const { dir, db } = await openEmpty();
  try {
    await db.appendRows(stateEntities, [
      { entityNumber: '10', legalName: 'Birch LLC', entityType: 'Limited Liability Company', scrapeDate: '2026-01-01' },
    ]);
    await db.appendRows(
      propertyParcels,
      ['BIRCH LLC', 'DOE JANE', 'ROE ANN', 'POE SAM'].map((ownerName, i) => ({
        parcelId: String(i), ownerName, ownerAddress: 'PO BOX 1', ownerZip: '99587', scrapeDate: '2026-12-14',
      })),
    );
    await loadNames(db, dir);
    await write(dir, { people: [person(1, 'Jane Doe')], nameLinks: [link('DOE JANE', '', id('psn', 1))], orgRelations: [relation(id('psn', 1), 'member_of', 'orgstate10')] });
    await loadNames(db, dir);

    const counted = await db.rows(
      "SELECT day::VARCHAR AS day, link, reviewed, by_rule, conflict, unlinked, not_applicable FROM linkage_history WHERE scope = 'all' ORDER BY link",
    );
    const none = { day: todayUtc(), reviewed: 0, by_rule: 0, conflict: 0, unlinked: 0, not_applicable: 0 };
    expect(counted).toEqual([
      { ...none, link: 'company_filing', reviewed: 1 },
      { ...none, link: 'org_people', reviewed: 1 },
      { ...none, link: 'owner_name', reviewed: 1, by_rule: 1, unlinked: 2 },
      { ...none, link: 'person_voter', unlinked: 1 },
    ]);
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
