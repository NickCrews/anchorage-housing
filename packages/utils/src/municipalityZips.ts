/**
 * The zip codes homes in the Municipality of Anchorage have. Other places
 * share the 995 prefix (Bethel is 99559, Anchor Point 99556), so a prefix
 * cannot stand for the Municipality. PO-box-only zips are left out: nobody
 * lives at one.
 */
export const MUNICIPALITY_ZIPS = [
  '99501',
  '99502',
  '99503',
  '99504',
  '99505', // JBER: Fort Richardson
  '99506', // JBER: Elmendorf
  '99507',
  '99508',
  '99513', // the federal building
  '99515',
  '99516',
  '99517',
  '99518',
  '99540', // Indian, Bird Creek
  '99567', // Chugiak
  '99577', // Eagle River
  '99587', // Girdwood, Portage
] as const;
