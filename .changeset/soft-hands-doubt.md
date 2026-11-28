---
'koja': patch
---

The ask card wraps long questions and commands inside its width, shrinks long space and project
labels so its cue and dismiss control keep their room, and names the list's dismiss control
`Dismiss all`. Its jump hint now names where `)` lands: this ask, or the space of the next pane that
needs you. A click on the hint stays on the hint instead of jumping to the displayed ask, and the
list's dismiss label shrinks instead of overflowing a narrow card. A card narrower than its title
row's fixed parts drops the decorative go-to cue before the dismiss control leaves its slot, and the
hint row shows a default cursor so it does not offer the card's click. The hint resolves from the
same space and pane snapshot as the card, so a tick reads the host once.
