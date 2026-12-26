# Curated data

Data a person or agent maintains by hand, one folder per subject. Each is
loaded into `curated_` tables.

- `names/`: people and organizations, and who the names in the sources are.
  See [People and organizations](../CONTRIBUTING.md#people-and-organizations).
- `dwellings/`: which dwelling a listing or registration is for, which
  registration covers a listing, and lodgings. See [Dwellings](../CONTRIBUTING.md#dwellings).

Prefer the `pnpm names` and `pnpm dwellings` commands to editing the files:
they check each row they write.
