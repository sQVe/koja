---
'koja': patch
---

The mock scene tests no longer replace the attention brief scene with a stub for the whole test
process, so a plain `bun test` reports the same result as `bun run test`.
