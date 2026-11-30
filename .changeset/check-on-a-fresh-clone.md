---
'koja': patch
---

`bun run check` now passes on a clone that never ran `bun run build`. The sandbox identity test
builds the mods it installs into a folder of its own, so CI runs the same test command a developer
runs and needs no build step of its own.
