import type { DataState } from '../../data/consumer.ts';
import { folderNameOf } from '../../data/fields.ts';
import { ticketIdOf } from '../../data/linearTickets.ts';
import type { StackNeed } from '../../data/pullNeeds.ts';
import { pullStackNeed } from '../../data/pullNeeds.ts';
import type { Pull } from '../../data/pulls.ts';
import type { Facts, TicketFacts } from '../../data/snapshot.ts';
import type { OwnPull, SpaceStack, WorktreeStackFacts } from '../../data/spaceStack.ts';
import { worktreeStackFactsOf } from '../../data/spaceStack.ts';
import type { KeptNeed } from './gitFacts.ts';
import { needAt, pullFailedAt } from './gitFacts.ts';
import type { InboxGroup } from './inbox.ts';
import { inboxGroups, inboxIds } from './inbox.ts';
import type { Project } from './projects.ts';
import { groupProjects, noFolds, shownRows, shownSpaces } from './projects.ts';
import { ownPullStatus } from './pullStatus.ts';
import { rowTitleOf, showsTitle } from './rows.ts';
import type { SidebarView } from './sidebarView.ts';
import type { FoldedKeys, GitInfo, ListedSpace } from './tree.ts';

export interface RowModel {
  row: ListedSpace;
  project: string;
  title: string;
  pull: Pull | null;
  ticket: TicketFacts | null;
  ticketTitle: string | null;
  need: StackNeed | null;
  // The stack PR that raises the shown need, when one is known.
  needPull: number | null;
  ownPull: OwnPull | null;
  ownStatus: string | null;
  stack: SpaceStack | null;
  // The row's PR facts come from a failed read.
  failed: boolean;
}

export type ListModel =
  | { view: 'projects'; projects: Project[]; rows: ReadonlyMap<string, RowModel>; ids: string[] }
  | {
      view: 'inbox';
      groups: InboxGroup[];
      failed: GitInfo[];
      rows: ReadonlyMap<string, RowModel>;
      ids: string[];
    };

interface ReadableRow {
  facts: Facts;
  git: GitInfo;
}

const readableRowOf = (state: DataState, row: ListedSpace): ReadableRow | null => {
  if (state.kind === 'unavailable' || row.git === null) {
    return null;
  }

  return { facts: state.snapshot.facts, git: row.git };
};

const stackFactsOf = (readable: ReadableRow): WorktreeStackFacts | null =>
  worktreeStackFactsOf(readable.facts, readable.git.worktreeKey);

const ticketOf = (readable: ReadableRow | null): TicketFacts | null => {
  if (readable === null) {
    return null;
  }

  const id = ticketIdOf(readable.git.branch, folderNameOf(readable.git.root));

  if (id === null) {
    return null;
  }

  return readable.facts.trackers[readable.git.repo.key]?.tickets[id] ?? null;
};

const ticketTitleOf = (ticket: TicketFacts | null, stackTitle: string | null): string | null => {
  if (showsTitle(stackTitle)) {
    return stackTitle;
  }

  return ticket?.title ?? null;
};

// The first pull in stack order that raises the shown need, or the branch's own pull outside a
// stack.
const needPullOf = (
  stack: SpaceStack | null,
  pull: Pull | null,
  need: StackNeed | null,
): number | null => {
  if (need === null) {
    return null;
  }

  const fromStack = stack?.pulls.find((entry) => entry.need === need)?.number ?? null;

  if (fromStack !== null) {
    return fromStack;
  }

  return pull !== null && pullStackNeed(pull, 'none') === need ? pull.number : null;
};

const ownPullFactsOf = (
  stackFacts: WorktreeStackFacts | null,
): { ownPull: OwnPull | null; pull: Pull | null; ownStatus: string | null } => {
  const ownPull = stackFacts?.ownPull ?? null;

  return {
    ownPull,
    pull: ownPull?.pull ?? null,
    ownStatus: ownPull === null ? null : ownPullStatus(ownPull.pull),
  };
};

const rowModelOf = (
  state: DataState,
  row: ListedSpace,
  project: string,
  headerTitle: string | null,
  lastNeeds: Map<string, KeptNeed>,
): RowModel => {
  const readable = readableRowOf(state, row);
  const stackFacts = readable === null ? null : stackFactsOf(readable);
  const ticket = ticketOf(readable);
  const { ownPull, pull, ownStatus } = ownPullFactsOf(stackFacts);
  const ticketTitle = ticketTitleOf(ticket, stackFacts?.title ?? null);

  const title = headerTitle ?? rowTitleOf(row.space.named, row.space.name, pull, ticketTitle);
  const need = needAt(state, row.git, stackFacts?.need ?? null, lastNeeds);
  const stack = stackFacts?.stack ?? null;

  return {
    row,
    project,
    title,
    pull,
    ticket,
    ticketTitle,
    need,
    needPull: needPullOf(stack, pull, need),
    ownPull,
    ownStatus,
    stack,
    failed: readable !== null && pullFailedAt(state, readable.git),
  };
};

const headerTitlesOf = (projects: Project[]): Map<string, string> => {
  const titles = new Map<string, string>();

  for (const project of projects) {
    if (project.main !== null) {
      titles.set(project.main.space.id, project.name);
    }
  }

  return titles;
};

const needOf = (rows: ReadonlyMap<string, RowModel>, row: ListedSpace): StackNeed | null =>
  rows.get(row.space.id)?.need ?? null;

// One Retry covers the whole list, so it holds each repository once, in list order.
const failedRepositories = (state: DataState, listed: ListedSpace[]): GitInfo[] => {
  const failed: GitInfo[] = [];
  const seen = new Set<string>();

  for (const row of listed) {
    const git = row.git;

    if (git === null || seen.has(git.repo.key)) {
      continue;
    }

    seen.add(git.repo.key);

    if (pullFailedAt(state, git)) {
      failed.push(git);
    }
  }

  return failed;
};

export const listModelOf = (input: {
  state: DataState;
  listed: ListedSpace[];
  folds: FoldedKeys;
  view: SidebarView;
  lastNeeds: Map<string, KeptNeed>;
}): ListModel => {
  const { state, listed, folds, view, lastNeeds } = input;
  const all = groupProjects(listed, noFolds);
  const shown = shownRows(all);
  const rows = new Map<string, RowModel>();
  const headerTitles = view === 'projects' ? headerTitlesOf(all) : new Map<string, string>();

  for (const { row, project } of shown) {
    const headerTitle = headerTitles.get(row.space.id) ?? null;

    rows.set(row.space.id, rowModelOf(state, row, project, headerTitle, lastNeeds));
  }

  if (view === 'inbox') {
    const groups = inboxGroups(shown, (row) => needOf(rows, row));
    const failed = failedRepositories(state, listed);

    return { view, groups, failed, rows, ids: inboxIds(groups) };
  }

  const projects = groupProjects(listed, folds);

  return {
    view,
    projects,
    rows,
    ids: shownSpaces(projects).map((row) => row.space.id),
  };
};
