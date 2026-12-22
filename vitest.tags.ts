/**
 * The test tags, shared by every package's vitest config: vitest rejects a
 * filter on a tag the config does not define. See "Tests" in CONTRIBUTING.md.
 */
export const tags = [
  { name: 'network', description: 'Makes requests to live services.', timeout: 120_000 },
  {
    name: 'blocks-datacenter-ips',
    description:
      'Calls a site that refuses datacenter IPs, e.g. with a Cloudflare 403. Run it from a home or office network.',
  },
  { name: 'hud-api-key', description: 'Needs a HUD User API token in HUD_API_TOKEN.' },
];
