---
'koja': patch
---

`scripts/sandbox-machine` now reuses a sandbox fixture when any ref or reflog reaches a commit, even
when HEAD is on an unborn branch. When the readable history reaches no commit, it moves the fixture
aside to `remote-fixture.unfinished` and builds it again, and it refuses when it cannot read that
history or when an earlier set-aside folder is still there.
