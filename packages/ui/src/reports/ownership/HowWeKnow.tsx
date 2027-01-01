import type { FC } from 'react';

/** How the owners are sorted: the rules of `queries/stock.ts`, for readers. */
export const HowWeKnow: FC = () => (
  <>
    <p>The Muni names an owner for every parcel, but not how they use it. We work that out from public records, so the totals are close and any one dwelling could be wrong.</p>
    <p>
      <b className="font-semibold">The owner lives there</b> if they claim the Muni's homeowner exemption on the parcel, or are registered to vote there, or have their tax bill sent there. If the signs point to different parcels, the exemption counts first and the tax bill last. Someone who lives
      there and does none of these is missed.
    </p>
    <p>
      <b className="font-semibold">Rented whole on Airbnb</b> means that an active listing of the whole dwelling was matched to the parcel. Short-term rentals on other sites are not counted here.
    </p>
    <p>
      <b className="font-semibold">Everything else</b> goes by how many dwellings the same owner has in the Muni besides their own home. One owner is everyone with the same name, everything we traced to the same person, and companies whose tax bills go to the same mailing address.
    </p>
    <p>
      <b className="font-semibold">Public or nonprofit owners</b> are governments, housing authorities, churches and charities, and the companies they set up to own a building.
    </p>
  </>
);
