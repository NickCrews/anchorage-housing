import type { Case } from './problems';

/**
 * The entities one case involves, as keys shared by the cards, the lines
 * between them and the map's pins: `listing:<id>`, `reg:<id>` and
 * `parcel:<id>`.
 */
export const listingKey = (id: string) => `listing:${id}`;
export const regKey = (id: string) => `reg:${id}`;
export const parcelKey = (id: string) => `parcel:${id}`;

/**
 * The keys to highlight for a hovered key. The registration's pin stands
 * for its parcel too, so the two light up together.
 */
export function highlighted(c: Case, hovered: string | null): Set<string> {
  const keys = new Set<string>();
  if (!hovered) return keys;
  keys.add(hovered);
  if (c.registration_id && c.place_parcel_id) {
    const reg = regKey(c.registration_id);
    const parcel = parcelKey(c.place_parcel_id);
    if (hovered === reg) keys.add(parcel);
    if (hovered === parcel) keys.add(reg);
  }
  return keys;
}
