---
'koja': patch
---

A sub-agent that finishes a turn while nobody looks at it now draws the finished check on its tab
and space, like an agent in a pane does. The check clears once the agent is looked at. A finished
turn nobody has seen is read from the core's turn count and its shared `herdr.seen` label, so a
background agent's finished work no longer disappears from the sidebar, the tab strip, and the
picker.
