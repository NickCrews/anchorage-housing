/** Dwelling and lodging ids: 'dwl' or 'lod' and a random UUID's 16 bytes in base64url, 25 characters in all. */

import { randomUUID } from 'node:crypto';

import { DWELLING_ID_PATTERN } from '@anchorage-housing/db/dwellingViews';
import { LODGING_ID_PATTERN } from '@anchorage-housing/db/lodgingViews';

const newId = (prefix: string) => `${prefix}${Buffer.from(randomUUID().replaceAll('-', ''), 'hex').toString('base64url')}`;

export function newDwellingId(): string {
  return newId('dwl');
}

export function isDwellingId(value: string): boolean {
  return DWELLING_ID_PATTERN.test(value);
}

export function newLodgingId(): string {
  return newId('lod');
}

export function isLodgingId(value: string): boolean {
  return LODGING_ID_PATTERN.test(value);
}
