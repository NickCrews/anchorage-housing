import { describe, expect, it } from 'vitest';
import { parseText } from '../src/rules.ts';
import { postText } from '../src/types.ts';

const parse = (text: string) => parseText({ textKey: 'k', text, postedOn: null });

describe('rules parser', () => {
  it('reads a whole-dwelling rental', () => {
    const text = '2 bed 1 bath apartment in Spenard, 850 sq ft. $1,450/mo plus $1,450 deposit. Utilities included. 1234 W 32nd Ave';
    const [offer] = parse(text).offers;
    expect(offer!.offerKind).toBe('for_rent');
    expect(offer!.buildingKind?.value).toBe('apartment');
    expect(offer!.bedrooms?.value).toBe(2);
    expect(offer!.bathrooms?.value).toBe(1);
    expect(offer!.sqft?.value).toBe(850);
    expect(offer!.prices).toEqual([
      { amount: 1450, role: 'rent', period: 'month', span: [text.indexOf('$1,450/'), text.indexOf('$1,450/') + 6] },
      { amount: 1450, role: 'deposit', period: null, span: [text.lastIndexOf('$1,450'), text.lastIndexOf('$1,450') + 6] },
    ]);
    expect(offer!.placeHint?.value).toBe('Spenard');
    expect(offer!.utilitiesIncluded?.value).toBe(true);
    expect(offer!.address?.value).toBe('1234 W 32nd Ave');
    const [start, end] = offer!.bedrooms!.span!;
    expect(text.slice(start, end)).toBe('2 bed');
  });

  it('reads a sale with a price over the sale threshold', () => {
    const [offer] = parse('For sale: 3 bedroom 2 bath house in Eagle River, $425,000. Call for a showing.').offers;
    expect(offer!.offerKind).toBe('for_sale');
    expect(offer!.prices).toMatchObject([{ amount: 425000, role: 'sale', period: null }]);
    expect(offer!.placeHint?.value).toBe('Eagle River');
  });

  it('treats a studio as zero bedrooms', () => {
    expect(parse('Studio for rent downtown, $950 a month').offers[0]!.bedrooms?.value).toBe(0);
  });

  it('reads a room for rent', () => {
    expect(parse('Room for rent in a shared house, $700/month, shared kitchen').offers[0]!.offerKind).toBe('room_for_rent');
  });

  it('labels the prices in a wanted post as a budget', () => {
    const [offer] = parse('ISO a 2 bedroom apartment to rent in Anchorage, budget up to $1,600 a month').offers;
    expect(offer!.offerKind).toBe('wanted_to_rent');
    expect(offer!.prices).toMatchObject([{ amount: 1600, role: 'budget', period: 'month' }]);
  });

  it('makes no offer for a post that is not about housing', () => {
    const parsed = parse('Anyone know a good mechanic for a Subaru?');
    expect(parsed.offers).toEqual([]);
    expect(parsed.housingProbability).toBeLessThan(0.3);
  });

  it('always makes an offer when the housing threshold is 0', () => {
    expect(parseText({ textKey: 'k', text: 'Message me', postedOn: null }, 0).offers).toHaveLength(1);
  });
});

describe('postText', () => {
  it('drops a title the body repeats and adds a price line the body lacks', () => {
    expect(postText({ title: '2BR', body: '2BR in Midtown', price_text: '$1,500' })).toBe('2BR in Midtown\n\n$1,500');
  });

  it('adds a marketplace location but not a group name', () => {
    expect(postText({ title: null, body: 'Cabin', price_text: null, location_text: 'Wasilla, AK', surface: 'marketplace' })).toBe(
      'Cabin\n\nWasilla, AK',
    );
    expect(postText({ title: null, body: 'Cabin', price_text: null, location_text: 'Anchorage Rentals', surface: 'group' })).toBe('Cabin');
  });

  it('adds the beds, lease and other detail lines the body lacks', () => {
    const post = { title: null, body: 'House, 3 beds', price_text: null, beds_text: '3 beds', lease_text: '12 months', other_details: 'Pets: cats OK' };
    expect(postText(post)).toBe('House, 3 beds\n\n12 months\n\nPets: cats OK');
  });
});

describe('rules parser on advertisement wording', () => {
  it('does not run an address across a line break', () => {
    expect(parse('House for rent $1,450 - 99507\n\n9499 Brayton Drive #89').offers[0]!.address?.value).toBe('9499 Brayton Drive #89');
  });

  it('skips a price reduction', () => {
    expect(parse('$40k Price Reduction on this 3 bedroom home! $750,000').offers[0]!.prices).toMatchObject([{ amount: 750000, role: 'sale' }]);
  });

  it('reads an advertisement saying "looking for" as a sale', () => {
    expect(parse('Your Alaska home awaits! 4 bedroom house $474,900. Looking for space and privacy?').offers[0]!.offerKind).toBe('for_sale');
  });

  it('reads a buyer with a budget as wanted to buy', () => {
    expect(parse('Looking for a house to buy in Palmer, pre-approved up to $400,000').offers[0]!.offerKind).toBe('wanted_to_buy');
  });
});
