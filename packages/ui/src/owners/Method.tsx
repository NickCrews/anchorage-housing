import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@sqlrooms/ui';
import type { FC, ReactNode } from 'react';

import { int, pct1 } from '../format';
import { REPO_URL } from '../site/links';
import { focusDialog } from '../components/InfoDialog';
import { MethodLink } from '../methods/MethodLink';
import { type Basis, countBy, type Data, type Dwelling } from './figures';
import { LARGE_OPERATOR } from '../queries/owners';
import { DwellingTip } from './Tips';

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h3 className="text-foreground text-sm font-semibold">{title}</h3>
    {children}
  </section>
);

const B: FC<{ children: ReactNode }> = ({ children }) => <b className="text-foreground font-medium">{children}</b>;

/** The rules of `who_homes` in `queries/owners.ts`, in the order they are tried. */
const RULES: { basis: Basis; title: ReactNode; place: string; strength: string; text: ReactNode }[] = [
  {
    basis: 'exemption_here',
    title: <>The <DwellingTip word="dwelling" /> has a homeowner exemption</>,
    place: 'On the parcel',
    strength: 'Document',
    text: 'The Muni lowers the property tax on an owner\'s primary residence for owners who apply. If the parcel the dwelling is on has that exemption, we take it that the owner lives there, unless the owner is a company, although an exemption can outlast a move until the Muni is told.',
  },
  {
    basis: 'voter_here',
    title: <>The owner is registered to vote at the <DwellingTip word="dwelling" /></>,
    place: 'On the parcel',
    strength: 'Document',
    text: 'A voter with the owner\'s first name and surname gives the dwelling as their residence. If the tax bill goes outside Alaska, we also require that they registered, or updated their registration, in 2024 or later, because otherwise they may have moved away and stayed on the list.',
  },
  {
    basis: 'exemption_elsewhere',
    title: 'Another parcel of the owner\'s has a homeowner exemption',
    place: 'On that other parcel',
    strength: 'Document',
    text: 'The owner claims a different parcel in the Muni as their primary residence, so the dwelling is not it.',
  },
  {
    basis: 'voter_elsewhere',
    title: 'The owner is registered to vote somewhere else in Alaska',
    place: 'At the residence on the voter list',
    strength: 'Document',
    text: 'A voter with the owner\'s name gets mail where the owner\'s tax bill goes, or lives there, and gives a residence that is not the dwelling.',
  },
  {
    basis: 'bill_here',
    title: <>The tax bill goes to the <DwellingTip word="dwelling" /></>,
    place: 'On the parcel, probably',
    strength: 'Likely',
    text: 'People usually have the bill sent home. We use this only for a person or trust, not a company, and only when the bill goes to just one of their dwellings. It would be wrong for someone whose tenant or manager forwards their mail.',
  },
  {
    basis: 'precinct',
    title: 'The owner votes, and keeps their address private',
    place: 'In the Muni, or elsewhere in Alaska',
    strength: 'Document, for the area only',
    text: 'The voter list gives a precinct even for a voter who keeps their address private. When such a voter is matched to the owner, the precinct tells us whether the owner lives in the Muni, but not where, because each precinct has thousands of voters. We count these owners as living somewhere other than the dwelling. If our records link the owner to such a voter, this rule comes before all the others, so that a tax record doesn\'t show where they live. Some of them do claim the dwelling as their home, so the number of owners who live on the parcel is a little higher than we show. If the tax bill goes outside Alaska, we also require that they registered, or updated their registration, in 2024 or later.',
  },
  {
    basis: 'bill_elsewhere',
    title: 'The tax bill goes somewhere else',
    place: 'The city of the mailing address',
    strength: 'Weak',
    text: 'When we have nothing better, we place the owner in the city on the tax bill, which may be the address of an office, a relative, an accountant or a mailbox. This wrongly places someone off the parcel if they live at the dwelling but get mail at a PO box, and have no exemption or voter record.',
  },
];

const share = (dwellings: Dwelling[], yes: (d: Dwelling) => boolean) => (dwellings.length ? dwellings.filter(yes).length / dwellings.length : null);

/** One dwelling per parcel, since the evidence is about the parcel. */
const perParcel = (dwellings: Dwelling[]) => [...new Map(dwellings.map((d) => [d.parcel, d])).values()];

/** How the report works out where an owner or operator lives, in full, and what it leaves out. */
export const MethodDialog: FC<{ data: Data | null; open: boolean; onClose: () => void }> = ({ data, open, onClose }) => {
  const known = (data?.dwellings ?? []).filter((d) => d.owner !== null);
  const counts = countBy(known, (d) => d.basis);
  const unknown = (data?.dwellings.length ?? 0) - known.length;
  const exempt = perParcel(known.filter((d) => d.isExempt && d.hasVoter));
  const billed = perParcel(known.filter((d) => d.billedHere && !d.isExempt && !d.isCompany && d.hasVoter));
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent onOpenAutoFocus={focusDialog} className="outline-none flex max-h-[calc(100dvh-3rem)] w-[min(48rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 rounded-lg p-0">
        <header className="border-b px-5 py-3.5 pr-12">
          <DialogTitle>Methodology</DialogTitle>
          <DialogDescription className="mt-1.5">
            This explains how we find out who owns and runs each dwelling and where they live, and what the report leaves out. No public record says where each owner lives, so we combine tax, voter and business records and rely on the
            strongest evidence we have for each owner.
          </DialogDescription>
        </header>
        <div className="text-muted-foreground min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-[13px] leading-relaxed">
          <Section title="1. Find the owner">
            <p>
              We start from the Muni registration id that an Airbnb listing shows, or from a registration we have matched to it. The registration's license names a parcel, and the Muni's parcel records name its owner. We can't find an owner this way
              for {int(unknown)} <DwellingTip />, mostly because the registration's license names no parcel, so we leave them out of every share about owners.
            </p>
            <p>
              One owner can hold several parcels under different names, so we look for names that belong together. We treat parcels as having the same owner when the names on them have the same words, or when the names are linked to the same person, or to a person
              and their company or trust. Some of those links were made by an AI reviewer. The rest were made by a rule, which applies only where a name can belong to just one company at the State, or to just one voter at the owner's mailing address.
            </p>
            <p>
              We also join parcels that share a mailing address in two other cases. One is when a small company owns one parcel and a person named in its State filing owns the other, and the other is when the two names are clearly
              spellings of the same one. For a company, we also use the members and officers in its State filing.
            </p>
            <p>
              We call a company small if its State filing names one to four people and no other organization, and says that at least one of them owns it. We count those people together as one owner. Any other company stays a company, and we say where it is
              based rather than where it lives. Because a matching name alone isn't enough to tie a person to a company, an owner with no shared address or link may be counted twice.
            </p>
          </Section>

          <Section title="2. Find the owner on the voter list">
            <p>The State's voter list gives each voter's residence. We take a voter to be the owner in one of two ways:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <B>By AI review.</B> An AI agent compared the records and linked them, with a note of why. It can be wrong.
              </li>
              <li>
                <B>By name and address.</B> The voter's first name and surname are both in the owner's name, and the voter lives at the dwelling or another parcel of the owner's, or lives or gets mail
                at the owner's mailing address.
              </li>
            </ul>
            <p>
              We never rely on a matching name alone, since many Alaskans share one. When we checked in December 2026, the second way found 355 of the 366 voters that AI reviewers had linked. Many voters keep their address private on the list, and we
              match those by name and mailing address. For them we use only the precinct they vote in, as rule 6 describes.
            </p>
          </Section>

          <Section title="3. Take the first rule that applies">
            <ol className="space-y-2">
              {RULES.map((rule, i) => (
                <li key={rule.basis} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span className="text-foreground font-medium">
                      {i + 1}. {rule.title}
                    </span>
                    <span className="text-foreground tabular-nums">
                      {int(counts[rule.basis] ?? 0)} <DwellingTip /> ({pct1((counts[rule.basis] ?? 0) / (known.length || 1))})
                    </span>
                  </div>
                  <p>
                    <B>Lives:</B> {rule.place}. <B>Evidence:</B> {rule.strength}.
                  </p>
                  <p className="mt-1">{rule.text}</p>
                </li>
              ))}
            </ol>
            <p>
              "On the parcel" means at the dwelling or at another on the same parcel, so it covers an owner who rents out a room in their house, one who lives in the other half of a duplex, and one who rents out their whole dwelling while they are away. An owner with several dwellings is
              counted once, at the nearest place.
            </p>
          </Section>

          <Section title="4. Check the rules against each other">
            <p>Where two kinds of evidence exist for the same owner, we can see how often they agree:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Of the <DwellingTip /> with an exemption whose owner has a matched voter record, <B>{pct1(share(exempt, (d) => d.voterHere))}</B> have an owner registered to vote
                there ({int(exempt.length)} checked).
              </li>
              <li>
                Of the dwellings that get the owner's tax bill, without an exemption but with a matched voter record,{' '}
                <B>{pct1(share(billed, (d) => d.voterHere))}</B> have an owner registered to vote there ({int(billed.length)} checked). That is how far to trust rule 5.
              </li>
            </ul>
            <p>
              Both figures are probably a little high, because a shared address is one of the ways we match a voter, which makes a voter at the dwelling easier to find than one
              somewhere else. Rules 6 and 7 cannot be checked this way, because they are used only where there is nothing to compare them with.
            </p>
          </Section>

          <Section title="Finding the operators, and where they live">
            <p>
              An operator is a person or company that runs a listing. Each listing names a host, and sometimes co-hosts who help run it, and we count all of them as operators. Airbnb gives only a first name or a business name for them. When several Airbnb
              profiles are linked to the same person or company, we count them as one operator.
            </p>
            <p>
              We take an operator to be the owner, or someone close to them, if an AI reviewer linked the two, if their names match, if the owning company's
              State filing names the operator, or if the operator votes where the owner gets mail. When all that matches is a first name, a surname or one word of a company's name, we use it only for an operator with one or two owners, because an operator with many is likely to share a name with one of them by chance.
            </p>
            <p>
              We count an operator who is tied to an owner as that owner, not as a second person. For anyone else, we can give a place only if we know who they are, and then we use where they vote or, failing that, the address on their business license or tax
              bill. The rest are shown as not known. A co-host who works for two or more owners, always alongside the same larger operator, is counted as part of that operator. We call an operator large if they run {LARGE_OPERATOR} or more dwellings in the Muni.
            </p>
          </Section>

          <Section title="What the report leaves out">
            <p>The report covers only what Airbnb and public records show, so it leaves out the following:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Dwellings rented only through Vrbo or booked directly, and registrations with no active Airbnb listing. <MethodLink method="coverage">What we miss</MethodLink>.</li>
              <li>Cleaners and others paid by an owner or operator, unless the listing names them as a co-host.</li>
              <li>Ties between an owner's companies that no source shows, so that such an owner is counted once for each company.</li>
              <li>How an operator and an owner split what a dwelling earns.</li>
              <li>Whether someone lives at the <DwellingTip word="dwelling" /> all year, since a person can claim a residence in Anchorage and spend the winter in Arizona.</li>
              <li>Which operators are tenants hosting the place they rent, since we can't tell them from other operators.</li>
              <li>Whether two people with the same surname are related. We treat an operator with the owner's surname as someone close to the owner.</li>
              <li>Anything that has changed since the records were made. The voter list, for example, is from April 2026.</li>
            </ul>
          </Section>

          <Section title="Privacy">
            <p>
              Clicking a number opens the records it counts, with each owner's name, where we think they live, and the evidence for it. We say only whether they live at the dwelling, elsewhere in the Muni, elsewhere in Alaska or outside it. These
              places come from public records, and some are wrong, because our matches to the voter list were made by a rule or by an AI rather than by a person. Each record says which. The voter list has no address for a voter who keeps it private, and we never say that an owner our records link to such a voter lives at a dwelling. The rules are in{' '}
              <a className="text-foreground underline" href={`${REPO_URL}/blob/main/packages/ui/src/queries/owners.ts`} target="_blank" rel="noreferrer">
                the code
              </a>
              .
            </p>
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
};
