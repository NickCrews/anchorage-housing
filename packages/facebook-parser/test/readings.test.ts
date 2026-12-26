import { describe, expect, it } from 'vitest';

import { batches, batchText, checkBatch } from '../src/batch.ts';
import { amountSpan, offerProblems, parsedPost, readReadings, unsupportedValues, writeReadings, type Reading } from '../src/readings.ts';

const at = (text: string, amount: number) => {
  const span = amountSpan(text, amount);
  return span && text.slice(...span);
};

describe('amountSpan', () => {
  it('finds an amount however it is written, and not inside a longer number', () => {
    expect(at('Rent $1,450/mo, deposit $1450', 1450)).toBe('$1,450');
    expect(at('$11,450 then 1450.00 a month', 1450)).toBe('1450');
    expect(at('Asking $385k', 385000)).toBe('$385k');
    expect(at('$650,000', 650)).toBeNull();
  });
});

describe('offerProblems', () => {
  it('accepts a full offer, and names what is wrong with a bad one', () => {
    expect(offerProblems({ kind: 'for_rent', building: 'cabin', beds: 0, rent: 900, period: 'month', place: 'Girdwood', furnished: false })).toEqual([]);
    expect(offerProblems({ kind: 'rental', beds: '2', pets: true })).toEqual(['kind: "rental"', 'beds: "2"', 'unknown field pets']);
    expect(offerProblems({ beds: 2 })).toEqual(['no kind']);
  });
});

describe('unsupportedValues', () => {
  it('lists amounts and an address that the text lacks', () => {
    const text = '$1,200 a month, 12 Example St. Apt 3';
    expect(unsupportedValues(text, { kind: 'for_rent', rent: 1200, address: '12 Example St Apt 3' })).toEqual([]);
    expect(unsupportedValues(text, { kind: 'for_rent', rent: 1300, address: '14 Example St' })).toEqual(['rent 1300', 'address 14 Example St']);
  });
});

describe('parsedPost', () => {
  const reading = (offers: Reading['offers']): Reading => ({ text_key: 'k', reader: 'claude@1', offers });

  it('finds each value in the text, and keeps every offer', () => {
    const text = 'Midtown studio $900, 1 bed $1,100';
    const post = parsedPost(reading([{ kind: 'for_rent', beds: 0, rent: 900, place: 'Midtown' }, { kind: 'for_rent', beds: 1, rent: 1100 }]), text);
    expect(post).toMatchObject({ parser: 'claude@1', housingProbability: 1 });
    expect(post.offers).toMatchObject([
      { bedrooms: { value: 0 }, prices: [{ amount: 900, role: 'rent', period: 'month', span: [15, 19] }], placeHint: { value: 'Midtown', span: [0, 7] } },
      { bedrooms: { value: 1 }, prices: [{ amount: 1100, role: 'rent' }], placeHint: null },
    ]);
  });

  it('looks up the town of a ZIP code when the reading names no place', () => {
    const place = (text: string, named?: string) => parsedPost(reading([{ kind: 'for_rent', ...(named ? { place: named } : {}) }]), text).offers[0]!.placeHint;
    expect(place('Cabin $300 - 99556')).toMatchObject({ value: 'Anchor Point', span: [13, 18] });
    expect(place('Condo - 99654-8000')).toMatchObject({ value: 'Wasilla' });
    expect(place('House - 99654, in Palmer', 'Palmer')).toMatchObject({ value: 'Palmer' });
    expect(place('Homes in 99654 and 99645')).toBeNull();
    expect(place('House $99654')).toBeNull();
  });

  it('calls what someone looking will pay a budget', () => {
    expect(parsedPost(reading([{ kind: 'wanted_to_buy', price: 400000 }]), '').offers[0]!.prices).toMatchObject([{ role: 'budget', period: null }]);
  });

  it('gives a post without an offer a housing probability of 0', () => {
    expect(parsedPost(reading([]), 'Couch, $50')).toMatchObject({ housingProbability: 0, offers: [] });
  });
});

describe('the readings file', () => {
  it('reads back what it wrote, sorted by key', () => {
    const readings = new Map(['b', 'a'].map((k) => [k, { text_key: k, reader: 'claude@1', offers: [] }]));
    const text = writeReadings(readings);
    expect(text.split('\n').map((l) => l.slice(0, 15))).toEqual(['{"text_key":"a"', '{"text_key":"b"', '']);
    expect(readReadings(text)).toEqual(readings);
  });
});

describe('batches', () => {
  const post = (text: string, textKey = text) => ({ textKey, text, postedOn: null });

  it('splits posts by length, and numbers and wraps them', () => {
    expect(batches([post('aaa'), post('bbb'), post('cccccccc')], 6).map((b) => b.length)).toEqual([2, 1]);
    expect(batchText([post('one'), post(`${'x'.repeat(1000)} ${'y'.repeat(1000)}`)]).split('\n').map((l) => l.length)).toEqual([14, 3, 0, 14, 1000, 1001, 0]);
  });

  it('matches answers to posts by number, and rejects what it cannot use', () => {
    const posts = ['Cabin $900', 'Couch', 'House', 'Room, I live at 1 Example St', 'Lot $5,000'].map((t) => post(t));
    const answers = [
      '{"n":1,"offers":[{"kind":"for_rent","rent":950}]}',
      '{"n":2,"offers":[]}',
      '{"n":3,"offers":[{"kind":"house"}]}',
      '{"n":4,"offers":[{"kind":"wanted_to_rent","address":"1 Example St"}]}',
    ].join('\n');
    const checked = checkBatch(posts, answers, 'claude@1');
    expect(checked.rejected).toEqual(['post 3: kind: "house"', 'post 5: 0 answers']);
    expect(checked.suspect).toEqual(['post 1: text lacks rent 950']);
    expect(checked.readings.map((r) => [r.text_key, r.offers])).toEqual([
      ['Cabin $900', [{ kind: 'for_rent', rent: 950 }]],
      ['Couch', []],
      ['Room, I live at 1 Example St', [{ kind: 'wanted_to_rent' }]],
    ]);
  });
});
