/**
 * What a query reading a view is typed as. These are checked by `tsc`
 * (`pnpm typecheck`); the queries are built, never run.
 */

import { and, eq, isNotNull } from 'drizzle-orm';
import { describe, expectTypeOf, it } from 'vitest';

import { qb } from '../src/sql.ts';
import { hosts, listings, listingsActive, registrations } from '../src/views.ts';

type Rows<Q> = Q extends { _: { result: infer R } } ? R : never;

describe('a query reading a view', () => {
  it("returns the view's column types", () => {
    const query = qb
      .select({ listingId: listingsActive.listingId, hostId: listingsActive.hostId, active: listingsActive.isActive })
      .from(listingsActive)
      .where(and(isNotNull(listingsActive.hostId), eq(listingsActive.listingType, 'entire_home')));
    expectTypeOf<Rows<typeof query>>().toEqualTypeOf<
      { listingId: bigint; hostId: bigint | null; active: boolean | null }[]
    >();

    const all = qb.select().from(registrations);
    expectTypeOf<Rows<typeof all>[number]['registrationId']>().toEqualTypeOf<string>();
    expectTypeOf<Rows<typeof all>[number]['issuedDate']>().toEqualTypeOf<string | null>();
    expectTypeOf<Rows<typeof all>[number]['airbnbListingsActive']>().toEqualTypeOf<number>();
  });

  it('makes a left-joined view nullable', () => {
    const query = qb
      .select({ name: hosts.name, listingId: listings.listingId })
      .from(listings)
      .leftJoin(hosts, eq(hosts.hostId, listings.hostId));
    expectTypeOf<Rows<typeof query>>().toEqualTypeOf<{ name: string | null; listingId: bigint }[]>();
  });

  it('rejects a column the view does not have, or a value of the wrong type', () => {
    // @ts-expect-error renamed to listing_type
    void listings.roomType;
    // @ts-expect-error not one of LISTING_TYPES
    eq(listingsActive.listingType, 'castle');
    // @ts-expect-error a DATE is a YYYY-MM-DD string
    eq(listings.validTo, 5);
  });
});
