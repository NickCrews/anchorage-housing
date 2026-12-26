# Curated data

Data a person or agent maintains by hand, one folder per subject. Each is
loaded into `curated_` tables.

- `entities/`: people and organizations, and the decisions linking names in
  the sources to them. See [Entities](../CONTRIBUTING.md#entities).
- `dwellings/`: which dwelling a listing or registration is for, which
  registration covers a listing, and lodgings. See [Dwellings](../CONTRIBUTING.md#dwellings).

Prefer the `pnpm entities` and `pnpm dwellings` commands to editing the files:
they check each row they write.
