import { describe, expect, it } from 'vitest';
import { postText } from '../src/types.ts';

describe('postText', () => {
  it('drops a title the body repeats and adds a price line the body lacks', () => {
    expect(postText({ title: '2BR', body: '2BR in Midtown', price_text: '$1,500' })).toBe('2BR in Midtown\n\n$1,500');
  });

  it('adds a marketplace location but not a group name', () => {
    expect(postText({ title: null, body: 'Cabin', price_text: null, location_text: 'Wasilla, AK', surface: 'marketplace' })).toBe('Cabin\n\nWasilla, AK');
    expect(postText({ title: null, body: 'Cabin', price_text: null, location_text: 'Anchorage Rentals', surface: 'group' })).toBe('Cabin');
  });
});
