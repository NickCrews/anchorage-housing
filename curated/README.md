# Curated data

Data a person or agent maintains by hand, one folder per subject. Each is
loaded into `curated_` tables.

- `entities/`: people and organizations, and the decisions linking names in
  the sources to them. See [Entities](../CONTRIBUTING.md#entities).
- `dwellings/`: decisions placing records in dwellings, corrections to
  dwellings, lodgings, and registrations matched to listings. See [Dwellings](../CONTRIBUTING.md#dwellings).

Prefer the `pnpm entities` and `pnpm dwellings` commands to editing the files:
they check each row they append.
