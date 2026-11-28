import type { Context } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';
import { run, shared, spaces } from 'herdr';

import type { DataState } from '../../data/consumer.ts';
import { readDataState } from '../../data/consumer.ts';
import type { DragState } from '../../kit/drag.ts';
import { dropAction, noDrag, setDragOver, startDrag } from '../../kit/drag.ts';
import { answeredPlaces } from './gitFacts.ts';
import type { Project } from './projects.ts';
import { groupProjects, noFolds } from './projects.ts';
import type { DropSide, ProjectChildren } from './spaceDrop.ts';
import { canDrop, dropMoves, projectDropMoves } from './spaceDrop.ts';
import type { ReorderCallbacks, RowInteraction } from './spaceRows.ts';
import type { ListedSpace } from './tree.ts';

type SidebarDrag = { kind: 'space'; state: DragState } | { kind: 'project'; state: DragState };

interface PendingDrop {
  kind: 'space' | 'project';
  // A space id, or a space id that anchors the project after its key changes.
  source: string;
  target: string;
  machine: string | null;
  side: DropSide;
}

export interface SidebarDragDeps {
  liveSpaces: (state: DataState) => ListedSpace[];
  projects: (state: DataState) => Project[];
  select: (id: string) => void;
}

export interface SidebarDragHandle {
  readonly refused: string | null;
  dragFor: (kind: SidebarDrag['kind']) => DragState;
  spaceInteraction: () => RowInteraction;
  projectReorder: (project: Project, ids: readonly string[]) => ReorderCallbacks;
  settle: (state: DataState) => void;
  endDrag: () => void;
}

const liveIds = (): string[] => spaces().map((space) => space.id);

const anchorOf = (project: Project): string | null =>
  project.main?.space.id ?? project.spaces[0]?.space.id ?? null;

const projectOfAnchor = (projects: readonly Project[], anchor: string): Project | undefined =>
  projects.find(
    (project) =>
      project.main?.space.id === anchor || project.spaces.some((row) => row.space.id === anchor),
  );

const sideOf = (order: readonly string[], source: string, target: string): DropSide => {
  const from = order.indexOf(source);
  const to = order.indexOf(target);

  return from !== -1 && to !== -1 && from < to ? 'after' : 'before';
};

export const createSidebarDrag = (deps: SidebarDragDeps): SidebarDragHandle => {
  let drag: SidebarDrag = { kind: 'space', state: noDrag };

  let refused: string | null = null;

  const pendingDrops: PendingDrop[] = [];

  const dragFor = (kind: SidebarDrag['kind']): DragState =>
    drag.kind === kind ? drag.state : noDrag;

  const membershipPending = (state: DataState, machine: string | null): boolean => {
    const answered = answeredPlaces(state);

    return deps.liveSpaces(state).some((row) => {
      // A home space has no folder to scan, so its answer never arrives.
      const waiting = row.place.folder !== '' && row.git === null && !answered.has(row.place.key);

      return (row.place.machine ?? null) === machine && waiting;
    });
  };

  const projectChildren = (state: DataState): ProjectChildren[] =>
    groupProjects(deps.liveSpaces(state), noFolds).map((project) =>
      project.spaces.map((row) => row.space.id),
    );

  const projectKeys = (state: DataState): string[] =>
    deps.projects(state).map((project) => project.key);

  const projectMoves = (
    state: DataState,
    source: string,
    target: Project,
    ids: readonly string[],
    side?: DropSide,
  ) => {
    const projects = groupProjects(deps.liveSpaces(state), noFolds)
      .filter((project) => project.machine === (target.machine ?? null))
      .map((project) => {
        const members = project.spaces.map((row) => row.space.id);

        if (project.main !== null) {
          members.push(project.main.space.id);
        }

        return { key: project.key, members };
      });

    return projectDropMoves(ids, projects, source, target.key, side);
  };

  const canDropOn = (state: DataState, sourceId: string, space: SpaceInfo): boolean => {
    const source = spaces().find((candidate) => candidate.id === sourceId);

    const sameMachine =
      source !== undefined && (source.machine ?? null) === (space.machine ?? null);

    if (!sameMachine) {
      return false;
    }

    return canDrop(projectChildren(state), sourceId, space.id);
  };

  const applySpaceDrop = (
    state: DataState,
    source: string,
    target: string,
    side: DropSide,
  ): void => {
    const moves = dropMoves(liveIds(), projectChildren(state), source, target, side);

    for (const move of moves) {
      run('space.move', { id: move.id, index: move.index });
    }
  };

  const applyProjectDrop = (
    state: DataState,
    sourceAnchor: string,
    targetAnchor: string,
    side: DropSide,
  ): void => {
    const projects = deps.projects(state);
    const source = projectOfAnchor(projects, sourceAnchor);
    const target = projectOfAnchor(projects, targetAnchor);

    if (source === undefined || target === undefined) {
      return;
    }

    const moves = projectMoves(state, source.key, target, liveIds(), side);

    for (const move of moves) {
      run('space.move', { id: move.id, index: move.index });
    }
  };

  const endDrag = (): void => {
    drag = { kind: 'space', state: noDrag };
    refused = null;
  };

  const dragOver = (space: SpaceInfo, cx: Context): void => {
    const { source, over } = drag.state;

    if (source === null || space.id === over || space.id === refused) {
      return;
    }

    const state = readDataState(shared, Date.now());
    const allowed = drag.kind === 'space' && canDropOn(state, source, space);

    drag = { ...drag, state: setDragOver(drag.state, space.id, allowed) };
    refused = allowed ? null : space.id;
    cx.notify();
  };

  const drop = (space: SpaceInfo, _ids: readonly string[], cx: Context): void => {
    const ids = liveIds();
    const action = dropAction(dragFor('space'), space.id, ids);

    endDrag();

    if (action?.kind === 'move') {
      const state = readDataState(shared, Date.now());
      const machine = space.machine ?? null;
      const side = sideOf(ids, action.id, space.id);

      if (membershipPending(state, machine)) {
        pendingDrops.push({ kind: 'space', source: action.id, target: space.id, machine, side });
      } else {
        applySpaceDrop(state, action.id, space.id, side);
      }
    } else if (action?.kind === 'select') {
      deps.select(action.id);
    }

    cx.notify();
  };

  const projectDragOver = (project: Project, cx: Context): void => {
    const { source, over } = drag.state;

    if (source === null || over === project.key || refused === project.key) {
      return;
    }

    const state = readDataState(shared, Date.now());
    const sourceProject = deps.projects(state).find((candidate) => candidate.key === source);
    const sameMachine = sourceProject !== undefined && sourceProject.machine === project.machine;
    const allowed = drag.kind === 'project' && sameMachine;

    drag = { ...drag, state: setDragOver(drag.state, project.key, allowed) };
    refused = allowed ? null : project.key;
    cx.notify();
  };

  const dropProject = (project: Project, _ids: readonly string[], cx: Context): void => {
    const state = readDataState(shared, Date.now());
    const keys = projectKeys(state);
    const action = dropAction(dragFor('project'), project.key, keys);

    endDrag();

    if (action?.kind === 'move') {
      const projects = deps.projects(state);
      const sourceProject = projects.find((candidate) => candidate.key === action.id);
      const sourceAnchor = sourceProject === undefined ? null : anchorOf(sourceProject);
      const targetAnchor = anchorOf(project);
      const machine = project.machine ?? null;
      const side = sideOf(keys, action.id, project.key);

      if (sourceAnchor !== null && targetAnchor !== null) {
        if (membershipPending(state, machine)) {
          pendingDrops.push({
            kind: 'project',
            source: sourceAnchor,
            target: targetAnchor,
            machine,
            side,
          });
        } else {
          applyProjectDrop(state, sourceAnchor, targetAnchor, side);
        }
      }
    } else if (action?.kind === 'select' && project.main !== null) {
      deps.select(project.main.space.id);
    }

    cx.notify();
  };

  const projectReorder = (project: Project, ids: readonly string[]): ReorderCallbacks => ({
    start: () => {
      refused = null;

      const keys = projectKeys(readDataState(shared, Date.now()));

      drag = { kind: 'project', state: startDrag(keys, keys.indexOf(project.key)) };
    },
    move: (cx) => {
      projectDragOver(project, cx);
    },
    drop: (cx) => {
      dropProject(project, ids, cx);
    },
  });

  const spaceInteraction = (): RowInteraction => ({
    kind: 'reorder',
    start: (space, rowIds) => {
      refused = null;

      drag = { kind: 'space', state: startDrag(rowIds, rowIds.indexOf(space.id)) };
    },
    move: (space, cx) => {
      dragOver(space, cx);
    },
    drop: (space, rowIds, cx) => {
      drop(space, rowIds, cx);
    },
  });

  const settle = (state: DataState): void => {
    if (pendingDrops.length === 0) {
      return;
    }

    const remaining: PendingDrop[] = [];

    for (const pending of pendingDrops) {
      if (membershipPending(state, pending.machine)) {
        remaining.push(pending);

        continue;
      }

      if (pending.kind === 'space') {
        applySpaceDrop(state, pending.source, pending.target, pending.side);
      } else {
        applyProjectDrop(state, pending.source, pending.target, pending.side);
      }
    }

    pendingDrops.splice(0, pendingDrops.length, ...remaining);
  };

  return {
    get refused() {
      return refused;
    },
    dragFor,
    spaceInteraction,
    projectReorder,
    settle,
    endDrag,
  };
};
