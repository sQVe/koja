# ADR 0010: Koja rolls up space and tab status itself

**Date**: 2026-11-03\
**Status**: Accepted\
**Related**: [ADR 0004 (Separate mods that share one UI kit)](./0004-separate-mods-one-kit.md)

## Context

The sidebar, the tab bar, and the picker each show one status mark for a space or a tab. The mark
should tell the user whether any work in it is blocked, running, finished, or quiet.

Herdr gives each space and tab a status, but it counts only the terminals that are panes in the tab.
A sub-agent that runs in the background has no pane, so Herdr's status never sees it. Herdr ranks an
unseen finished turn above running work, so a space can show done while another pane in it still
works.

Herdr gives mods a list of every terminal, with its parent, the word its program reports, the number
of turns it finished, and the turn the person last looked at (the core's `herdr.seen` label). Koja
can therefore tell a finished turn the user has not looked at from one they have, for a terminal
with or without a pane.

## Decision

Koja computes the status of each space and tab itself, in one shared function in the kit, and every
surface uses it instead of Herdr's status.

- Order is blocked, then working, then done, then idle. Blocked work needs the user now. Running
  work outranks an unseen finished turn, because a done mark on a space with running work reads as
  finished work that is not finished.
- An agent in a pane uses Herdr's status for that pane, done included.
- A terminal without a pane counts toward the tab of the nearest pane above it in the parent chain,
  at any depth. It counts as blocked (`blocked` or `error`), working, or done. It counts as done
  while its finished turn is newer than the turn the person last looked at, which is the rule Herdr
  applies to a pane.

One function keeps the three surfaces in agreement, as [ADR 0004](./0004-separate-mods-one-kit.md)
requires for shared logic.

Koja also keeps its own wait times for the sidebar's row ages, and saves them in the sidebar mod's
local storage so they last across a restart.

- A blocked or done space counts its age from when its rolled-up status entered that state. A saved
  time is kept only while the status stays the same.
- An idle space, or one without an agent, shows no age, because it waits on nothing.
- A space shows no age while it works, while the user shows it, or when Koja has no time for it.

## Consequences

### Positive

- Blocked work takes priority over everything else in a space or tab.
- A space or tab shows done only after all work in it stops.
- A sub-agent's finished turn draws a done mark until the person looks at that agent.
- The sidebar, tab bar, and picker cannot disagree about a status.

### Negative

- An unseen finished turn is hidden while any pane or sub-agent in the same space or tab works.
- Koja's status can differ from the status Herdr shows for the same space or tab.
- A wait time starts when Koja first sees the state. A change while Koja is not running counts from
  its next start.
- When Herdr exposes a full status for every terminal, this function should move to it, and this ADR
  must change.

## Alternatives considered

### Use Herdr's space and tab status

Keep reading the status Herdr gives each space and tab. Rejected because it ignores background
sub-agents.

### Change Herdr

Make Herdr roll up every terminal in the Herdr fork. Rejected because Koja would carry a Herdr
change it does not own. The request goes to Herdr upstream instead.

### Use Herdr's `changed_at` for wait times

Count a row's age from the time Herdr records for an agent's last status change. Rejected because
Herdr's `changed_at` is empty after a restart.

### Count an idle space's age from when the user last showed it

Rejected because leaving a space reset its age to `now`, so the age measured the user's own
switching instead of any wait.

### Count an idle space's age from when its agent stopped working

Rejected because an idle space needs nothing from the user, so its age adds noise to the sidebar.

### Guess done for terminals without a pane

Treat a terminal without a pane as done when its turn is newer than the last turn Herdr recorded as
seen. Rejected at first because Herdr's seen state then lived only in memory that mods could not
read, so the guess would show wrong marks. The core now shares that turn as `herdr.seen`, so the
rule reads a fact instead of guessing, and it is the rule above.
