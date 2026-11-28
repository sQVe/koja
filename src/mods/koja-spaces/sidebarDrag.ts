import type { Context } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';
import { run, shared, spaces } from 'herdr';

import type { DataState } from '../../data/consumer.ts';
import { readDataState } from '../../data/consumer.ts';
import type { DragState } from '../../kit/drag.ts';
import { dropAction, noDrag, setDragOver, startDrag } from '../../kit/drag.ts';
import type { Project } from './projects.ts';
import { groupProjects, noFolds } from './projects.ts';
import type { ProjectChildren } from './spaceDrop.ts';
import { canDrop, dropMoves, projectDropMoves } from './spaceDrop.ts';
import type { ReorderCallbacks, RowInteraction } from './spaceRows.ts';
import type { ListedSpace } from './tree.ts';

type SidebarDrag = { kind: 'space'; state: DragState } | { kind: 'project'; state: DragState };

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
  endDrag: () => void;
}

export const createSidebarDrag = (deps: SidebarDragDeps): SidebarDragHandle => {
  let drag: SidebarDrag = { kind: 'space', state: noDrag };

  let refused: string | null = null;

  const dragFor = (kind: SidebarDrag['kind']): DragState =>
    drag.kind === kind ? drag.state : noDrag;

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

    return projectDropMoves(ids, projects, source, target.key);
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

  const drop = (space: SpaceInfo, ids: readonly string[], cx: Context): void => {
    const action = dropAction(dragFor('space'), space.id, ids);

    endDrag();

    if (action?.kind === 'move') {
      const state = readDataState(shared, Date.now());
      const moves = dropMoves(ids, projectChildren(state), action.id, space.id);

      for (const move of moves) {
        run('space.move', { id: move.id, index: move.index });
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

  const dropProject = (project: Project, ids: readonly string[], cx: Context): void => {
    const state = readDataState(shared, Date.now());
    const action = dropAction(dragFor('project'), project.key, projectKeys(state));

    endDrag();

    if (action?.kind === 'move') {
      for (const move of projectMoves(state, action.id, project, ids)) {
        run('space.move', { id: move.id, index: move.index });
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

  return {
    get refused() {
      return refused;
    },
    dragFor,
    spaceInteraction,
    projectReorder,
    endDrag,
  };
};
