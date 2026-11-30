import { HoverCard } from 'gpui-base';
import type { Context, Element } from 'gpui-kit';
import type { SpaceInfo } from 'herdr';

import type { StackNeed } from '../../data/pullNeeds.ts';
import type { Pull } from '../../data/pulls.ts';
import type { DragState } from '../../kit/drag.ts';
import { dragLine } from '../../kit/drag.ts';
import type { DropMark, StackCardModel } from '../../kit/index.ts';
import {
  colors,
  controlSize,
  detailText,
  emptyWorkSlot,
  listRow,
  projectHeader,
  spaceMark,
  spacing,
  stackCard,
  stackProgress,
  watchMark,
  workIcon,
} from '../../kit/index.ts';
import type { Color } from '../../kit/palette.ts';
import type { WatchAction } from '../../kit/space/watches.ts';
import type { Project } from './projects.ts';
import { rowCut } from './rows.ts';
import type { SpaceLinks } from './spaceLinks.ts';
import type { SetCardClosed } from './spaceMenu.ts';
import { bindSpaceMenu } from './spaceMenu.ts';
import type { ListedSpace } from './tree.ts';

interface RowBaseState {
  drag: DragState;
  refused: string | null;
  cursor: string | null;
  age: string | null;
  // The ready-to-merge watch the row shows as an eye beside its work icon.
  watch: WatchAction | null;
}

export type RowInteraction =
  | {
      kind: 'reorder';
      start: (space: SpaceInfo) => void;
      move: (space: SpaceInfo, cx: Context) => void;
      drop: (space: SpaceInfo, cx: Context) => void;
    }
  | {
      kind: 'select';
      select: (id: string, cx: Context) => void;
    };

export interface RowState extends RowBaseState {
  title: string;
  need: StackNeed | null;
  needPull: number | null;
  // The row's PR facts come from a failed read, so its facts draw muted.
  failed: boolean;
  progress: { merged: number; total: number } | null;
  card: StackCardModel | null;
  cardClosedFor: string | null;
  setCardClosed: SetCardClosed;
  links: SpaceLinks;
  interaction: RowInteraction;
}

export interface ReorderCallbacks {
  start: () => void;
  move: (cx: Context) => void;
  drop: (cx: Context) => void;
}

export interface HeaderState extends RowBaseState {
  nameTooltip: string | undefined;
  hovered: string | null;
  onHover: (spaceId: string, hovered: boolean, cx: Context) => void;
  toggleFold: (key: string, cx: Context) => void;
  reorder: ReorderCallbacks;
  links: SpaceLinks;
}

const dropMark = (state: RowBaseState, id: string, ids: readonly string[]): DropMark | undefined =>
  state.refused === id ? 'refused' : dragLine(state.drag, id, ids);

const stackNeedOf = (needPull: number | null, ownPull: number | null): boolean =>
  needPull !== null && needPull !== ownPull;

// The stack facts an Inbox row's end draws, which its title gives up its width to.
const drawsStackFacts = (state: RowState): boolean =>
  state.progress !== null || state.need !== null || state.watch !== null;

// The end facts an Inbox row draws beside its project name, which its title gives up its width to.
const drawsEndFacts = (state: RowState): boolean => state.age !== null || drawsStackFacts(state);

// A failed or busy Inbox row keeps a narrower title floor, so its project name and its end facts
// fit in the sidebar's width.
const titleFloorOf = (state: RowState, projectName: string | null): number | undefined => {
  if (projectName === null) {
    return undefined;
  }

  return state.failed || drawsEndFacts(state)
    ? controlSize.inboxRowLabelMinWidth
    : controlSize.rowLabelMinWidth;
};

// A failed Inbox row has no room for its progress once its project name and age are drawn.
const dropsProgress = (projectName: string | null, failed: boolean): boolean =>
  projectName !== null && failed;

const projectDetail = (projectName: string): Element =>
  detailText(projectName)
    .max_w(controlSize.inboxProjectNameMaxWidth)
    .truncate()
    .tooltip(projectName);

// A dim fact that yields its width to the project name, and cuts with an ellipsis.
const yieldingDetail = (text: string, color?: Color): Element =>
  detailText(text, color).min_w(0).flex_shrink(spacing.medium).truncate();

// A stack number cuts in the middle, so its digits stay visible when the row is tight. The work mark
// beside it keeps the need's full text as a tooltip.
const stackNumberDetail = (text: string, color?: Color): Element =>
  yieldingDetail(text, color).text_ellipsis_middle();

const projectAndAgeOf = (projectName: string | null, age: string | null): Element[] => {
  const details: Element[] = [];

  if (projectName !== null) {
    details.push(projectDetail(projectName));
  }

  if (age !== null) {
    details.push(yieldingDetail(age));
  }

  return details;
};

// A stack row's card lists the stack's titles, so its own title tooltip would cover them.
const titleTooltipOptionOf = (state: RowState): { labelTooltip?: string } =>
  state.card === null ? { labelTooltip: state.title } : {};

const needPullLabel = (
  needPull: number,
  ownPull: number | null,
  projectName: string | null,
): string => {
  const number = `#${needPull}`;

  return stackNeedOf(needPull, ownPull) && projectName === null ? `Stack ${number}` : number;
};

const needPullEndOf = (
  state: RowState,
  ownPull: number | null,
  projectName: string | null,
): Element[] => {
  if (state.need === null || state.needPull === null) {
    return [];
  }

  // An Inbox row is narrow, so it names only the number; the work mark's tooltip says the number is
  // the stack's.
  const label = needPullLabel(state.needPull, ownPull, projectName);
  const color = state.failed ? colors().muted : undefined;

  return [stackNumberDetail(label, color)];
};

export const attachReorder = (element: Element, callbacks: ReorderCallbacks): void => {
  element
    .on_mouse_down('left', () => {
      callbacks.start();
    })
    .on_mouse_move((_event, cx) => {
      callbacks.move(cx);
    })
    .on_mouse_up('left', (_event, cx) => {
      callbacks.drop(cx);
    });
};

const attachInteraction = (
  element: Element,
  space: SpaceInfo,
  interaction: RowInteraction,
): void => {
  if (interaction.kind === 'reorder') {
    attachReorder(element, {
      start: () => {
        interaction.start(space);
      },
      move: (cx) => {
        interaction.move(space, cx);
      },
      drop: (cx) => {
        interaction.drop(space, cx);
      },
    });
  } else {
    element.on_click((_event, cx) => {
      interaction.select(space.id, cx);
    });
  }
};

const cardWrap = (
  element: Element,
  space: SpaceInfo,
  card: StackCardModel | null,
  closed: boolean,
): Element => {
  if (card === null || closed) {
    return element;
  }

  return HoverCard.new(`stack-card-${space.id}`)
    .trigger(element)
    .content(stackCard(card))
    .anchor('left_center');
};

const workSlotOf = (state: RowState, pull: Pull | null): Element => {
  if (state.need === null) {
    return emptyWorkSlot();
  }

  return workIcon(state.need, {
    pull: state.needPull,
    muted: state.failed,
    stack: stackNeedOf(state.needPull, pull?.number ?? null),
  });
};

const rowEndOf = (state: RowState, pull: Pull | null, projectName: string | null): Element[] => {
  const end = projectAndAgeOf(projectName, state.age);

  if (state.progress !== null && !dropsProgress(projectName, state.failed)) {
    end.push(stackProgress({ ...state.progress, label: 'count', muted: state.failed }));
  }

  end.push(workSlotOf(state, pull));

  if (state.watch !== null) {
    end.push(watchMark(state.watch));
  }

  end.push(...needPullEndOf(state, pull?.number ?? null, projectName));

  return end;
};

export const row = (
  listed: ListedSpace,
  ids: readonly string[],
  state: RowState,
  pull: Pull | null,
  ticketTitle: string | null,
  projectName: string | null,
): Element => {
  const { space } = listed;
  const drop = dropMark(state, space.id, ids);
  const end = rowEndOf(state, pull, projectName);

  const rowState = space.active ? 'selected' : 'normal';
  const labelMinWidth = titleFloorOf(state, projectName);

  const element = listRow({
    size: 'small',
    inset: true,
    state: rowState,
    start: spaceMark(listed.status),
    label: state.title,
    ...titleTooltipOptionOf(state),
    cut: rowCut(space.named, pull, ticketTitle),
    ...(labelMinWidth === undefined ? {} : { labelMinWidth }),
    ...(drop === undefined ? {} : { drop }),
    dragged: state.drag.source === space.id && state.drag.over !== space.id,
    cursor: state.cursor === space.id,
    end,
  }).id(`space-${space.id}`);

  attachInteraction(element, space, state.interaction);
  bindSpaceMenu(element, space, state.links, state.setCardClosed);

  element.on_hover((hovered, cx) => {
    if (!hovered) {
      state.setCardClosed(space.id, false, cx);
    }
  });

  return cardWrap(element, space, state.card, state.cardClosedFor === space.id);
};

const foldable = (project: Project): boolean => project.spaces.length + project.hidden > 0;

export const headerRow = (
  project: Project,
  main: ListedSpace,
  ids: readonly string[],
  state: HeaderState,
): Element => {
  const { space } = main;
  const drop = dropMark(state, project.key, ids);

  const element = projectHeader({
    kind: 'space',
    name: project.name,
    ...(state.nameTooltip === undefined ? {} : { nameTooltip: state.nameTooltip }),
    ...(project.machine === null ? {} : { machine: project.machine }),
    folded: project.folded,
    hidden: project.hidden,
    onToggle: (cx) => {
      state.toggleFold(project.key, cx);
    },
    status: main.status,
    age: state.age,
    watch: state.watch,
    selected: space.active,
    cursor: state.cursor === space.id,
    hovered: state.hovered === space.id,
    dragged: state.drag.source === project.key && state.drag.over !== project.key,
    ...(drop === undefined ? {} : { drop }),
  }).id(`space-${space.id}`);

  attachReorder(element, state.reorder);

  bindSpaceMenu(element, space, state.links, null);

  if (foldable(project)) {
    element.on_hover((hovered, cx) => {
      state.onHover(space.id, hovered, cx);
    });
  }

  return element;
};
