# marginproof.core.library

**Lane A.** This package holds the platform rules library: versioned fee schedules and stacking semantics, stored as data.

## Owns

- `shopify.py`, `shopee.py`, `tiktok.py`: schedules with ids of the form `<platform>_<fee>@<YYYY-MM-DD>`.
- A registry that looks up a schedule by id and lists the versions available for F5.

## Contract

- Each schedule records `effective`, `source_url`, `last_checked`, and `status` (`demo` or `verified`).
- Existing versions are **never edited**. A change is a new version.
- Use the `update-fee-schedule` skill.

## Must not import

`solver`, `ai`, `api`, `verify`, `oracle`.

Registry: [docs/PLATFORM-RULES.md](../../../../../docs/PLATFORM-RULES.md).
