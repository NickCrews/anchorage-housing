/** Dwelling ids: 'dwl' and a random UUID's 16 bytes in base64url, 25 characters in all. */

import { randomUUID } from 'node:crypto';

import { DWELLING_ID_PATTERN } from '@anchorage-housing/db/dwellingViews';

export function newDwellingId(): string {
  return `dwl${Buffer.from(randomUUID().replaceAll('-', ''), 'hex').toString('base64url')}`;
}

export function isDwellingId(value: string): boolean {
  return DWELLING_ID_PATTERN.test(value);
}
