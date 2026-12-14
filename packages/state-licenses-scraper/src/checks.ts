/**
 * Data-quality checks on the fetched layer, run before
 * `state_business_licenses` is replaced. Any failed error-severity check
 * leaves the table as it was and makes the scrape exit non-zero, which
 * blocks publishing.
 */

import type { ArcgisFeature } from '@anchorage-housing/muni-gis-client/arcgis';
import type { CheckResult, Severity } from '@anchorage-housing/utils/checks';

import { LAYER_FIELDS, type LicenseRow } from './store.ts';

/**
 * Fewer licenses than this fails the scrape. The layer held 85,918 on
 * 2026-12-14, so a shortfall means a truncated or broken layer.
 */
export const MIN_LICENSES = 60_000;

export function runLayerChecks(features: readonly ArcgisFeature[], rows: readonly LicenseRow[]): CheckResult[] {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  const fields = new Set(features.flatMap((feature) => Object.keys(feature.attributes)));
  const missing = LAYER_FIELDS.filter((field) => !fields.has(field));
  check(
    'state_license_fields',
    'error',
    missing.length === 0,
    missing.length ? `the layer lacks ${missing.join(', ')}` : 'the layer has every field the table takes',
  );

  check(
    'state_license_count',
    'error',
    rows.length >= MIN_LICENSES,
    `the layer has ${rows.length} licenses (min ${MIN_LICENSES})`,
  );

  const seen = new Set<string>();
  const duplicated = new Set<string>();
  let unnumbered = 0;
  for (const row of rows) {
    if (row.licenseNumber === null) unnumbered++;
    else if (seen.has(row.licenseNumber)) duplicated.add(row.licenseNumber);
    else seen.add(row.licenseNumber);
  }
  check(
    'state_license_number_unique',
    'error',
    unnumbered === 0 && duplicated.size === 0,
    `${duplicated.size} duplicated license numbers, ${unnumbered} rows without one` +
      (duplicated.size ? `; e.g. ${[...duplicated].slice(0, 5).join(', ')}` : ''),
  );

  // The layer is described as active licenses only. Others are kept, but
  // the views read every row as active.
  const inactive = rows.filter((row) => row.status !== 'Active').length;
  check(
    'state_license_all_active',
    'warn',
    inactive === 0,
    `${inactive} licenses with a status other than Active`,
  );

  return results;
}
