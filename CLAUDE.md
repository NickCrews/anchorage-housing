See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout, commands and conventions.

In a cloud session, run `pnpm test:datacenter`, not `pnpm test`: some live sites
refuse datacenter IPs, so tests tagged `blocks-datacenter-ips` fail there.
