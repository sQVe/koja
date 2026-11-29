import type { Context } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';
import { run, shared, spaces } from 'herdr';

import type { DataState } from '../../data/consumer.ts';
import { readDataState } from '../../data/consumer.ts';
import type { DragState, DropAction } from '../../kit/drag.ts';
import { dropAction, noDrag, setDragOver, startDragFromId } from '../../kit/drag.ts';
import { answeredPlaces, unreadPlace } from './gitFacts.ts';
import type { Project } from './projects.ts';
import { groupProjects, noFolds, placeProjectKey, rowsOfProject } from './projects.ts';
import type { ProjectChildren } from './spaceDrop.ts';
import { canDrop, dropMoves, projectDropMoves } from './spaceDrop.ts';
import type { ReorderCallbacks, RowInteraction } from './spaceRows.ts';
import type { ListedSpace } from './tree.ts';

type SidebarDrag = { kind: 'space'; state: DragState } | { kind: 'project'; state: DragState };

export interface SidebarDragDeps {
  liveIds: () => string[];
  liveSpaces: (state: DataState) => ListedSpace[];
  projects: (state: DataState) => Project[];
  select: (id: string) => void;
}

export interface SidebarDragHandle {
  readonly refused: string | null;
  dragFor: (kind: SidebarDrag['kind']) => DragState;
  refusalTooltip: (project: Project) => string | undefined;
  refreshProjectDrag: (state: DataState) => void;
  spaceInteraction: () => RowInteraction;
  projectReorder: (project: Project) => ReorderCallbacks;
  endDrag: () => void;
}

const readingTooltip = 'Still reading Git facts. Drop again in a moment.';

export const createSidebarDrag = (deps: SidebarDragDeps): SidebarDragHandle => {
  let drag: SidebarDrag = { kind: 'space', state: noDrag };

  let refused: string | null = null;

  let refusedReason: string | null = null;

  const dragFor = (kind: SidebarDrag['kind']): DragState =>
    drag.kind === kind ? drag.state : noDrag;

  // A project's key changes from its place to its repository when the facts arrive, so the place
  // finds the same project on either side of that change.
  const liveProject = (state: DataState, key: string): Project | undefined => {
    const projects = groupProjects(deps.liveSpaces(state), noFolds);
    const exact = projects.find((candidate) => candidate.key === key);

    if (exact !== undefined) {
      return exact;
    }

    return projects.find((candidate) =>
      rowsOfProject(candidate).some((row) => placeProjectKey(row.place.key) === key),
    );
  };

  const projectRows = (state: DataState, key: string): ListedSpace[] => {
    const project = liveProject(state, key);

    return project === undefined ? [] : rowsOfProject(project);
  };

  const projectUnread = (state: DataState, key: string): boolean => {
    const answered = answeredPlaces(state);

    return projectRows(state, key).some((row) => unreadPlace(answered, row));
  };

  const dragUnread = (state: DataState, source: string | null, target: string): boolean => {
    const sourceUnread = source !== null && projectUnread(state, source);

    return sourceUnread || projectUnread(state, target);
  };

  const projectDropVerdict = (
    state: DataState,
    source: string | null,
    project: Project,
  ): { allowed: boolean; reason: string | null } => {
    const sourceProject = source === null ? undefined : liveProject(state, source);
    const sameMachine = sourceProject !== undefined && sourceProject.machine === project.machine;
    const unread = dragUnread(state, source, project.key);

    const allowed = sameMachine && !unread;
    const reason = sameMachine && unread ? readingTooltip : null;

    return { allowed, reason };
  };

  const projectChildren = (state: DataState): ProjectChildren[] =>
    groupProjects(deps.liveSpaces(state), noFolds).map((project) =>
      project.spaces.map((row) => row.space.id),
    );

  const projectKeys = (state: DataState): string[] =>
    deps.projects(state).map((project) => project.key);

  const projectMoves = (state: DataState, source: string, target: Project) => {
    const projects = groupProjects(deps.liveSpaces(state), noFolds)
      .filter((project) => project.machine === (target.machine ?? null))
      .map((project) => {
        const members = project.spaces.map((row) => row.space.id);

        if (project.main !== null) {
          members.push(project.main.space.id);
        }

        return { key: project.key, members };
      });

    return projectDropMoves(deps.liveIds(), projects, source, target.key);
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

  const endDrag = (): void => {
    drag = { kind: 'space', state: noDrag };
    refused = null;
    refusedReason = null;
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
    refusedReason = null;
    cx.notify();
  };

  const drop = (space: SpaceInfo, cx: Context): void => {
    const order = deps.liveIds();
    const action = dropAction(dragFor('space'), space.id, order);

    endDrag();

    if (action?.kind === 'move') {
      const state = readDataState(shared, Date.now());
      const moves = dropMoves(order, projectChildren(state), action.id, space.id);

      for (const move of moves) {
        run('space.move', { id: move.id, index: move.index });
      }
    } else if (action?.kind === 'select') {
      deps.select(action.id);
    }

    cx.notify();
  };

  // The target of a project drag is its hovered header, or the header whose refusal is still shown.
  const nextProjectTarget = (
    state: DataState,
    sourceKey: string,
    started: boolean,
  ): { over: string | null; refused: string | null; reason: string | null } | null => {
    const targetKey = started ? refused : (drag.state.over ?? refused);
    const target = targetKey === null ? undefined : liveProject(state, targetKey);

    // A row refusal belongs to the space drag path, so a project drag leaves it alone.
    if (targetKey !== null && target === undefined) {
      return null;
    }

    if (started) {
      return { over: sourceKey, refused: null, reason: null };
    }

    if (target === undefined) {
      return { over: null, refused: null, reason: null };
    }

    const verdict = projectDropVerdict(state, sourceKey, target);

    if (verdict.allowed) {
      return { over: target.key, refused: null, reason: null };
    }

    return { over: null, refused: target.key, reason: verdict.reason };
  };

  // A project's key changes from its place to its repository when the facts arrive. Both the
  // pointer move and the draw reconcile the drag through this function, so a stale key cannot
  // survive a render. It must not notify: a draw that reads it may already be running.
  const refreshProjectDrag = (state: DataState): void => {
    if (drag.kind !== 'project' || drag.state.source === null) {
      return;
    }

    const sourceKey = liveProject(state, drag.state.source)?.key ?? drag.state.source;
    const started = drag.state.over === drag.state.source;
    const next = nextProjectTarget(state, sourceKey, started);

    if (next === null) {
      drag = { kind: 'project', state: { ...drag.state, source: sourceKey } };

      return;
    }

    drag = { kind: 'project', state: { source: sourceKey, over: next.over } };
    refused = next.refused;
    refusedReason = next.reason;
  };

  const projectDragOver = (project: Project, cx: Context): void => {
    const state = readDataState(shared, Date.now());
    const hovered = liveProject(state, project.key) ?? project;

    refreshProjectDrag(state);

    const { source, over } = drag.state;

    if (source === null || over === hovered.key || refused === hovered.key) {
      return;
    }

    const verdict =
      drag.kind === 'project'
        ? projectDropVerdict(state, source, hovered)
        : { allowed: false, reason: null };

    drag = { ...drag, state: setDragOver(drag.state, hovered.key, verdict.allowed) };
    refused = verdict.allowed ? null : hovered.key;
    refusedReason = verdict.reason;
    cx.notify();
  };

  const refusalTooltip = (project: Project): string | undefined => {
    if (refused !== project.key) {
      return undefined;
    }

    return refusedReason ?? undefined;
  };

  const applyProjectDrop = (state: DataState, action: DropAction, project: Project): void => {
    if (action.kind === 'move') {
      for (const move of projectMoves(state, action.id, project)) {
        run('space.move', { id: move.id, index: move.index });
      }

      return;
    }

    const main = project.main;

    if (main !== null) {
      deps.select(main.space.id);
    }
  };

  const dropProject = (project: Project, cx: Context): void => {
    const state = readDataState(shared, Date.now());
    const action = dropAction(dragFor('project'), project.key, projectKeys(state));
    const live = deps.projects(state).find((candidate) => candidate.key === project.key);

    const unreadMove = action?.kind === 'move' && dragUnread(state, action.id, project.key);

    endDrag();

    if (action !== null && live !== undefined && !unreadMove) {
      applyProjectDrop(state, action, live);
    }

    cx.notify();
  };

  const projectReorder = (project: Project): ReorderCallbacks => ({
    start: () => {
      refused = null;
      refusedReason = null;

      drag = { kind: 'project', state: startDragFromId(project.key) };
    },
    move: (cx) => {
      projectDragOver(project, cx);
    },
    drop: (cx) => {
      dropProject(project, cx);
    },
  });

  const spaceInteraction = (): RowInteraction => ({
    kind: 'reorder',
    start: (space) => {
      refused = null;
      refusedReason = null;

      drag = { kind: 'space', state: startDragFromId(space.id) };
    },
    move: (space, cx) => {
      dragOver(space, cx);
    },
    drop: (space, cx) => {
      drop(space, cx);
    },
  });

  return {
    get refused() {
      return refused;
    },
    dragFor,
    refusalTooltip,
    refreshProjectDrag,
    spaceInteraction,
    projectReorder,
    endDrag,
  };
};
