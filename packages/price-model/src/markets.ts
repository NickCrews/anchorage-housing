/**
 * Markets: the regions whose prices are modeled separately. A judgement,
 * so it lives here: an offer's market comes from the place its post names,
 * else from its group's place.
 */

const PLACE_MARKETS: Record<string, string> = {
  anchorage: 'anchorage',
  'eagle river': 'anchorage',
  chugiak: 'anchorage',
  girdwood: 'anchorage',
  indian: 'anchorage',
  'peters creek': 'anchorage',
  birchwood: 'anchorage',
  muldoon: 'anchorage',
  'mountain view': 'anchorage',
  midtown: 'anchorage',
  downtown: 'anchorage',
  spenard: 'anchorage',
  fairview: 'anchorage',
  'government hill': 'anchorage',
  'airport heights': 'anchorage',
  'rogers park': 'anchorage',
  turnagain: 'anchorage',
  'sand lake': 'anchorage',
  huffman: 'anchorage',
  hillside: 'anchorage',
  'south anchorage': 'anchorage',
  'east anchorage': 'anchorage',
  'west anchorage': 'anchorage',
  jber: 'anchorage',
  wasilla: 'mat_su',
  palmer: 'mat_su',
  'big lake': 'mat_su',
  houston: 'mat_su',
  willow: 'mat_su',
  talkeetna: 'mat_su',
  'trapper creek': 'mat_su',
  sutton: 'mat_su',
  butte: 'mat_su',
  knik: 'mat_su',
  'mat-su': 'mat_su',
  mat_su: 'mat_su',
  juneau: 'juneau',
  douglas: 'juneau',
  'mendenhall valley': 'juneau',
  'auke bay': 'juneau',
  fairbanks: 'fairbanks',
  'north pole': 'fairbanks',
  ester: 'fairbanks',
  kenai: 'kenai_peninsula',
  soldotna: 'kenai_peninsula',
  sterling: 'kenai_peninsula',
  nikiski: 'kenai_peninsula',
  homer: 'kenai_peninsula',
  'anchor point': 'kenai_peninsula',
  ninilchik: 'kenai_peninsula',
  kasilof: 'kenai_peninsula',
  hope: 'kenai_peninsula',
  seward: 'kenai_peninsula',
  kenai_peninsula: 'kenai_peninsula',
};

export const MARKETS = ['anchorage', 'mat_su', 'juneau', 'fairbanks', 'kenai_peninsula', 'other'] as const;

/** The market for an offer, from the place its post names and its group's place hint. */
export function marketOf(placeHint: string | null, groupPlaceHint: string | null): string {
  return PLACE_MARKETS[(placeHint ?? groupPlaceHint ?? '').toLowerCase()] ?? 'other';
}
