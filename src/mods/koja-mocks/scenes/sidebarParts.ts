import { h_flex, v_flex } from 'gpui-base';
import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import {
  colors,
  emptyWorkSlot,
  linkText,
  listRow,
  projectHeader,
  rowHeight,
  sidebarSize,
  spaceFooter,
  spaceMark,
  spacing,
  stackCard,
  stackCardHeight,
  stackProgress,
  viewSwitch,
  workIcon,
} from '../../../kit/index.ts';
import type { WorkNeed } from '../../../kit/index.ts';
import { stackCardFixture } from '../stackCardFixture.ts';
import type { FakeProject, FakeSpace, FakeStack, RowLook } from './sidebarPartsData.ts';
import { fakeProjects, selectedLinks, selectedPull } from './sidebarPartsData.ts';

const views = [
  { id: 'projects', label: 'Projects' },
  { id: 'inbox', label: 'Inbox' },
];

const rowPitch = (): number => rowHeight.small + spacing.xxsmall;

const groupHeight = (project: FakeProject): number =>
  rowHeight.small + project.spaces.length * rowPitch();

const hoveredRowCenter = (): number => {
  let top = spacing.small + rowHeight.small;

  for (const project of fakeProjects) {
    top += sidebarSize.groupGap;

    const index = project.spaces.findIndex((space) => space.look === 'hovered');

    if (index !== -1) {
      return top + rowHeight.small + index * rowPitch() + spacing.xxsmall + rowHeight.small / 2;
    }

    top += groupHeight(project);
  }

  return top;
};

const stackNeedOf = (stack: FakeStack | undefined): { work: WorkNeed; pull: number } | null =>
  stack !== undefined && 'work' in stack ? { work: stack.work, pull: stack.pull } : null;

const stackProgressOf = (stack: FakeStack): { merged: number; total: number } => ({
  merged: stack.merged,
  total: stack.total,
});

const workMarkOf = (space: FakeSpace): Element => {
  const stackNeed = stackNeedOf(space.stack);

  if (space.need !== undefined) {
    return workIcon(space.need);
  }

  if (stackNeed !== null) {
    return workIcon(stackNeed.work, { pull: stackNeed.pull, stack: true });
  }

  return emptyWorkSlot();
};

const spaceEnd = (space: FakeSpace): Element[] => {
  const end: Element[] = [];

  if (space.stack !== undefined) {
    end.push(stackProgress({ ...stackProgressOf(space.stack), label: 'count' }));
  }

  end.push(workMarkOf(space));

  return end;
};

const spaceRow = (space: FakeSpace): Element => {
  const state = space.look === 'selected' ? 'selected' : 'normal';

  return listRow({
    size: 'small',
    inset: true,
    state,
    hovered: space.look === 'hovered',
    start: spaceMark(space.agent),
    label: space.title,
    end: spaceEnd(space),
  });
};

const projectGroup = (project: FakeProject): Element =>
  v_flex()
    .flex_none()
    .gap(spacing.xxsmall)
    .child(
      projectHeader({
        kind: 'fold',
        name: project.name,
        folded: false,
        hidden: 0,
        hovered: false,
        onToggle: () => undefined,
      }),
    )
    .children(project.spaces.map((space) => spaceRow(space)));

// The switch's pill text lines up with the project names under it.
const switchLine = (): Element =>
  h_flex()
    .h(rowHeight.small)
    .flex_none()
    .px(spacing.xsmall)
    .items_center()
    .child(viewSwitch({ options: views, active: 'projects', onSelect: () => undefined }));

const spacesWithLook = (look: RowLook): FakeSpace[] =>
  fakeProjects.flatMap((project) => project.spaces).filter((space) => space.look === look);

const selectedFooter = (selected: FakeSpace): Element => {
  const stackNeed = stackNeedOf(selected.stack);

  return spaceFooter({
    title: selected.title,
    ...(selected.stack === undefined ? {} : { progress: stackProgressOf(selected.stack) }),
    pull: { link: linkText(`#${selectedPull.number}`), status: selectedPull.status },
    ...(stackNeed === null ? {} : { stack: stackNeed }),
    links: selectedLinks.map((link) => linkText(link)),
  });
};

const sidebar = (): Element => {
  const groups = v_flex()
    .flex_1()
    .min_h(0)
    .pt(sidebarSize.groupGap)
    .gap(sidebarSize.groupGap)
    .children(fakeProjects.map((project) => projectGroup(project)));

  const footers = spacesWithLook('selected').map((space) => selectedFooter(space));

  return v_flex()
    .w(sidebarSize.width)
    .h_full()
    .flex_none()
    .pt(spacing.small)
    .pb(spacing.xsmall)
    .child(switchLine())
    .child(groups)
    .children(footers);
};

const stackCardOf = (space: FakeSpace): Element => {
  const model = { ...stackCardFixture, title: space.title };

  return div()
    .absolute()
    .left(sidebarSize.width - spacing.xxsmall)
    .top(hoveredRowCenter() - stackCardHeight(model) / 2)
    .child(stackCard(model));
};

export const sidebarPartsScene = (): Element => {
  const cards = spacesWithLook('hovered').map((space) => stackCardOf(space));

  return div().relative().flex_1().min_h(0).bg(colors().chrome).child(sidebar()).children(cards);
};
