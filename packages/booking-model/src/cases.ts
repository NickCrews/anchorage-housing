/**
 * Made-up listings that show why it is hard to tell which nights guests booked:
 * what we would have seen of each, the stories that fit it, and what the middle
 * estimate counts. `test/cases.test.ts` runs every one through the statements
 * in `nights.ts`, so `counted` is what they really give.
 *
 * Days and nights are counted from 1, a Monday. Night 5 is the one from day 5 to day 6.
 */

import type { StayLength } from '@anchorage-housing/utils/airbnbValues';

import { SAME_DAY_PER_SHARE, STAY_CHANCE, STAY_LENGTH_NIGHTS } from './nights.ts';

export const CASE_NIGHTS = 28;
/** The first day we looked. */
export const CASE_FIRST_LOOK = -7;

/** Who had the nights: a guest through Airbnb, one through another site, the host, or no one. */
export type Who = 'guest' | 'elsewhere' | 'host' | 'nobody';
export type Span = { from: number; nights: number };

export type Case = {
  id: string;
  title: string;
  minNights: number;
  /** The day whose calendar shows the trouble best. */
  look: number;
  /** Days in a row we failed to look. */
  missed?: Span;
  /** `seenOn` is the day we first saw it closed, or null if it already was on our first look. */
  closings: (Span & { seenOn: number | null })[];
  /** `length` is null when Airbnb gave no stay length. */
  reviews: { checkout: number; length: StayLength | null }[];
  stories: { title: string; spans: (Span & { who: Who; name: string })[] }[];
  /** How much of a booked night each of these nights counts as. Any other night is open, and counts as `lateChance`. */
  counted: (Span & { chance: number; long?: true })[];
  /** Whether the evidence settles it, so that `counted` is what we want. If not, it only records what the estimates do. */
  settled: boolean;
  hard: string;
  verdict: string;
};

/**
 * How much of a booked night an open one counts as, for guests who booked after the last look: more on a busier listing.
 * Long closings do not make a listing busy, since they may be the host's.
 */
export function lateChance(c: Case): number {
  const busy = c.counted.reduce((sum, s) => sum + (s.long ? 0 : s.nights * s.chance), 0) / CASE_NIGHTS;
  return SAME_DAY_PER_SHARE * busy;
}

const FEW = STAY_LENGTH_NIGHTS['few-nights'].max!;

export const CASES: Case[] = [
  {
    id: 'back-to-back',
    title: 'Back-to-back guests',
    minNights: 2,
    look: 4,
    closings: [
      { from: 5, nights: 4, seenOn: -4 },
      { from: 9, nights: 5, seenOn: -1 },
      { from: 14, nights: 6, seenOn: 3 },
    ],
    reviews: [],
    stories: [
      { title: 'Three guests', spans: [{ from: 5, nights: 4, who: 'guest', name: 'Ana' }, { from: 9, nights: 5, who: 'guest', name: 'Ben' }, { from: 14, nights: 6, who: 'guest', name: 'Cleo' }] },
      { title: 'The host, three times', spans: [{ from: 5, nights: 4, who: 'host', name: 'Host' }, { from: 9, nights: 5, who: 'host', name: 'Host' }, { from: 14, nights: 6, who: 'host', name: 'Host' }] },
    ],
    counted: [{ from: 5, nights: 15, chance: STAY_CHANCE.short }],
    settled: true,
    hard: 'On any one day the calendar shows 15 closed nights in a row, just as it would if the host had left for two weeks.',
    verdict: 'The nights closed on three different days, in three pieces. Bookings arrive like that. Hosts seldom close a calendar that way, so we count three stays.',
  },
  {
    id: 'long-closing',
    title: 'One long closing',
    minNights: 2,
    look: 1,
    closings: [{ from: 8, nights: 12, seenOn: -2 }],
    reviews: [],
    stories: [
      { title: 'A long stay', spans: [{ from: 8, nights: 12, who: 'guest', name: 'Dev, working nearby' }] },
      { title: "The host's own use", spans: [{ from: 8, nights: 12, who: 'host', name: "The host's parents visit" }] },
    ],
    counted: [{ from: 8, nights: 12, chance: STAY_CHANCE.long, long: true }],
    settled: false,
    hard: 'Twelve nights closed at once. A guest booking them and a host closing them look exactly the same.',
    verdict: 'We cannot tell, so we count the chance: about 7 in 10 closings this long are guests. That is wrong for this listing either way, and right on average.',
  },
  {
    id: 'reviews-split',
    title: 'Closed since before we looked',
    minNights: 1,
    look: 2,
    closings: [{ from: 3, nights: 18, seenOn: null }],
    reviews: [
      { checkout: 12, length: 'few-nights' },
      { checkout: 21, length: 'few-nights' },
    ],
    stories: [
      { title: 'Four guests', spans: [{ from: 3, nights: 5, who: 'guest', name: 'Eli' }, { from: 8, nights: 4, who: 'guest', name: 'Fay ★' }, { from: 12, nights: 5, who: 'guest', name: 'Gus' }, { from: 17, nights: 4, who: 'guest', name: 'Hana ★' }] },
      { title: 'The host in between', spans: [{ from: 3, nights: 5, who: 'host', name: 'The host' }, { from: 8, nights: 4, who: 'guest', name: 'Fay ★' }, { from: 12, nights: 5, who: 'host', name: 'The host' }, { from: 17, nights: 4, who: 'guest', name: 'Hana ★' }] },
    ],
    counted: [
      { from: 3, nights: 12 - FEW - 3, chance: STAY_CHANCE.rest },
      { from: 12 - FEW, nights: FEW, chance: 1 },
      { from: 12, nights: 21 - FEW - 12, chance: STAY_CHANCE.rest },
      { from: 21 - FEW, nights: FEW, chance: 1 },
    ],
    settled: false,
    hard: 'These nights were closed on our first look, so we never saw them close in pieces. The calendar alone gives 18 nights and no clue.',
    verdict: `Two guests wrote reviews, on days 12 and 21, and each stayed "a few nights": at most ${FEW}. So we count up to ${FEW} nights before each checkout, and count the rest at half: about that many leftovers turn out to be guests.`,
  },
  {
    id: 'short-closing',
    title: 'Three ordinary nights',
    minNights: 2,
    look: 8,
    closings: [{ from: 12, nights: 3, seenOn: 4 }],
    reviews: [],
    stories: [
      { title: 'A guest', spans: [{ from: 12, nights: 3, who: 'guest', name: 'Ivy' }] },
      { title: 'Booked on another site', spans: [{ from: 12, nights: 3, who: 'elsewhere', name: 'Vrbo' }] },
      { title: 'The host', spans: [{ from: 12, nights: 3, who: 'host', name: 'Cousins' }] },
    ],
    counted: [{ from: 12, nights: 3, chance: STAY_CHANCE.short }],
    settled: false,
    hard: 'Nothing on Airbnb tells these apart. If a booking on another site closes the Airbnb calendar, it looks like one made here.',
    verdict: 'We count every ordinary short closing as a guest. Most are, but this is where the estimates read high, and nothing we collect can correct it.',
  },
  {
    id: 'gap',
    title: 'The night nobody could book',
    minNights: 2,
    look: 4,
    closings: [
      { from: 5, nights: 4, seenOn: -5 },
      { from: 10, nights: 5, seenOn: -2 },
      { from: 9, nights: 1, seenOn: 2 },
    ],
    reviews: [],
    stories: [
      { title: 'A gap', spans: [{ from: 5, nights: 4, who: 'guest', name: 'Kai' }, { from: 9, nights: 1, who: 'nobody', name: '0' }, { from: 10, nights: 5, who: 'guest', name: 'Lena' }] },
      { title: 'Kai stays one more', spans: [{ from: 5, nights: 5, who: 'guest', name: 'Kai' }, { from: 10, nights: 5, who: 'guest', name: 'Lena' }] },
    ],
    counted: [
      { from: 5, nights: 4, chance: STAY_CHANCE.short },
      { from: 9, nights: 1, chance: STAY_CHANCE.gap },
      { from: 10, nights: 5, chance: STAY_CHANCE.short },
    ],
    settled: true,
    hard: 'Two bookings leave one night between them, and this host takes no fewer than two. Airbnb shows it closed, just like a booked night.',
    verdict: 'Too short for the minimum stay, so it was almost surely empty. Now and then the guest before or after adds it.',
  },
  {
    id: 'day-before',
    title: 'Closed the day before',
    minNights: 1,
    look: 12,
    closings: [{ from: 13, nights: 2, seenOn: 12 }],
    reviews: [],
    stories: [
      { title: 'A late guest', spans: [{ from: 13, nights: 2, who: 'guest', name: 'Max' }] },
      { title: 'The host gave up', spans: [{ from: 13, nights: 2, who: 'host', name: 'Too late to clean' }] },
    ],
    counted: [{ from: 13, nights: 2, chance: STAY_CHANCE.dayBefore }],
    settled: false,
    hard: 'Guests book late, and hosts stop taking bookings late. Both close the night just before it comes.',
    verdict: 'Closings like this are reviewed about three quarters as often as earlier ones, so that is the chance we give them.',
  },
  {
    id: 'blind-spot',
    title: 'Booked after our last look',
    minNights: 1,
    look: 16,
    closings: [{ from: 4, nights: 3, seenOn: -3 }],
    reviews: [{ checkout: 18, length: 'one-night' }],
    stories: [
      { title: 'One same-day guest', spans: [{ from: 4, nights: 3, who: 'guest', name: 'Nia' }, { from: 17, nights: 1, who: 'guest', name: '★' }] },
      { title: 'Two of them', spans: [{ from: 4, nights: 3, who: 'guest', name: 'Nia' }, { from: 10, nights: 1, who: 'guest', name: 'Pat' }, { from: 17, nights: 1, who: 'guest', name: '★' }] },
    ],
    counted: [
      { from: 4, nights: 3, chance: STAY_CHANCE.short },
      { from: 17, nights: 1, chance: 1 },
    ],
    settled: false,
    hard: 'We look early in the morning. A guest who books that evening leaves no mark: every look we took showed night 17 open.',
    verdict: 'A review on day 18 from someone who stayed one night gives it away. Pat wrote none, so we give every open night a small chance that someone like Pat came. It is larger on busier listings.',
  },
  {
    id: 'cutoff',
    title: 'A listing that shuts every night',
    minNights: 1,
    look: 6,
    closings: [
      ...Array.from({ length: CASE_NIGHTS }, (_, i) => i + 1)
        .filter((night) => night < 10 || night > 13)
        .map((night) => ({ from: night, nights: 1, seenOn: night - 2 })),
      { from: 10, nights: 4, seenOn: 1 },
    ],
    reviews: [],
    stories: [
      { title: 'One guest', spans: [{ from: 1, nights: 9, who: 'nobody', name: 'Empty' }, { from: 10, nights: 4, who: 'guest', name: 'Remy' }, { from: 14, nights: 15, who: 'nobody', name: 'Empty' }] },
      { title: 'A guest every night', spans: [{ from: 1, nights: 9, who: 'guest', name: 'Nine guests, a night each' }, { from: 10, nights: 4, who: 'guest', name: 'Remy' }, { from: 14, nights: 15, who: 'guest', name: 'Fifteen guests, a night each' }] },
    ],
    counted: [
      { from: 1, nights: 9, chance: 0 },
      { from: 10, nights: 4, chance: STAY_CHANCE.short },
      { from: 14, nights: 15, chance: 0 },
    ],
    settled: true,
    hard: 'This host takes no booking later than three days ahead. So every night closes two days before it comes, and looks as if someone booked it.',
    verdict: "Nearly all of the listing's nights close at the same lead. Guests would not all book exactly two days ahead, so we take it as the host's cutoff and count only the nights that closed earlier.",
  },
  {
    id: 'missed-days',
    title: "Days we didn't look",
    minNights: 2,
    look: 11,
    missed: { from: 2, nights: 9 },
    closings: [{ from: 14, nights: 9, seenOn: 11 }],
    reviews: [],
    stories: [
      { title: 'Two guests', spans: [{ from: 14, nights: 4, who: 'guest', name: 'Sam' }, { from: 18, nights: 5, who: 'guest', name: 'Tess' }] },
      { title: 'One guest', spans: [{ from: 14, nights: 9, who: 'guest', name: 'Uma' }] },
      { title: 'The host', spans: [{ from: 14, nights: 9, who: 'host', name: 'Repairs' }] },
    ],
    counted: [{ from: 14, nights: 9, chance: STAY_CHANCE.long, long: true }],
    settled: false,
    hard: 'Our scrape failed for nine days. Bookings made on different days in that time all turn up at once, as one long closing.',
    verdict: 'Two short bookings here would count as less than they were. Looking every day is what keeps this rare.',
  },
];
