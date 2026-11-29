---
'koja': patch
---

A sidebar fold stays when two windows fold different projects, and a space whose id looks like an
object key still shows. A non-Git project folded before this release opens once on the first draw
after upgrading.

A sidebar drag reads the live space order when it drops, so a project drop selects the project's
current main space. The sidebar no longer writes the space order while it draws.
