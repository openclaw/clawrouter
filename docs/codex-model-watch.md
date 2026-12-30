# Codex model watch

[Codex model changes](../.github/workflows/codex-catalog-watch.yml) runs daily at 08:17 UTC and on manual dispatch. Run locally with Node 24.22 or later: `node scripts/watch-codex-models.mjs`. It reads public release metadata and tagged catalogs, never downloads an executable, and uses no provider key.

- Green means no tracked model changes. A release warning still needs client qualification.
- A failed comparison lists added and removed models and changed fields in the Actions summary. A missing tag, malformed catalog or fetch error is a monitoring failure, not evidence of incompatibility.
- Review affected descriptors against the router's projected catalog and run native task checks with a verified client before updating `reviewed` in the script. Do not advance it just to clear a warning.

This checks bundled descriptors, not account-specific discovery, server behavior, or whether every upstream model should be offered. The field list is explicit: review new upstream fields separately.
