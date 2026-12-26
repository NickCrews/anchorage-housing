/** Lodging ids: 'lod' and a random UUID's 16 bytes in base64url, 25 characters in all. */

import { randomUUID } from 'node:crypto';

import { LODGING_ID_PATTERN } from '@anchorage-housing/db/lodgingViews';

export function newLodgingId(): string {
  return `lod${Buffer.from(randomUUID().replaceAll('-', ''), 'hex').toString('base64url')}`;
}

export function isLodgingId(value: string): boolean {
  return LODGING_ID_PATTERN.test(value);
}
