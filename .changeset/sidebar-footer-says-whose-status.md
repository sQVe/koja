---
'koja': patch
---

Five sidebar fixes from the third judge round. The footer says which PR a status belongs to: the
space's own PR draws `#505 · Checks passing` on its own line, and a need from a lower stack PR draws
`Stack: #503 · CI failing` below it, in the footer and in the row's mark tooltip. A failed PR read
says so in words, `Could not read PRs. Showing the last known facts.`, names the failed projects in
Inbox, and starts the footer's line with `Last known:`. The footer title wraps to two lines and its
place line reads `<project> / <space> · <ticket>` with the full text as a tooltip. The stack card
footer shows `1/3 merged` instead of `3 PRs`. A row with a stack card draws no title tooltip, and a
cut project name carries its full text.
