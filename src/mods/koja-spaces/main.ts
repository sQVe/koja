import { ScrollHandle, v_flex } from 'gpui-base';
import type { AsyncContext, Context, Element } from 'gpui-kit';
import { div, View } from 'gpui-kit';
import type { PaneInfo, SpaceInfo } from 'herdr';
import {
  agents,
  checking,
  exec,
  nextCommand,
  notify,
  panes,
  run,
  setShared,
  shared,
  spaces,
  terminals,
} from 'herdr';

import type { DataState } from '../../data/consumer.ts';
import { readDataState } from '../../data/consumer.ts';
import type { DataHost } from '../../data/host.ts';
import { startDataHost } from '../../data/host.ts';
import { placeOfSpace, placesOf } from '../../data/places.ts';
import { createPullRetryClient } from '../../data/pullRetry/pullRetry.ts';
import { dragLine } from '../../kit/drag.ts';
import type { StatusRollup } from '../../kit/index.ts';
import {
  colors,
  controlSize,
  hoveredAfter,
  layoutRoot,
  listActionOf,
  readSection,
  repeat,
  rollupStatuses,
  rowHeight,
  spacing,
  withTextRole,
} from '../../kit/index.ts';
import type { SpaceSelectionDeps } from '../../kit/space/spaceSelection.ts';
import { readSpaceSelection, runSpaceCommand } from '../../kit/space/spaceSelection.ts';
import type { SpaceWatches } from '../../kit/space/watches.ts';
import {
  clearWatches,
  emptySpaceWatches,
  readSpaceWatches,
  watchAt,
  writeSpaceWatches,
} from '../../kit/space/watches.ts';
import type { SpaceOrder } from '../../kit/spaceOrder.ts';
import type { CloseWatch } from './closeFollow.ts';
import { closeFollowStep } from './closeFollow.ts';
import { cursorRow, halfPageOf, moveCursor } from './cursor.ts';
import { foldedSet } from './folded.ts';
import type { KeptNeed } from './gitFacts.ts';
import { answeredPlaces, gitInfoAt, pullFailedAt } from './gitFacts.ts';
import { inboxRows } from './inbox/inboxRows.ts';
import type { ListModel, RowModel } from './listModel.ts';
import { listModelOf } from './listModel.ts';
import { stackProgressOf } from './progress.ts';
import { projectRows } from './projectRows.ts';
import type { Project } from './projects.ts';
import { groupProjects } from './projects.ts';
import { selectedFooter } from './selectedFooter.ts';
import { createSidebarDrag } from './sidebarDrag.ts';
import { sidebarViewKey, readSidebarView } from './sidebarView.ts';
import { spaceLinksOf } from './spaceLinks.ts';
import { createOrderPublisher } from './spaceOrder.ts';
import type { HeaderState, RowInteraction, RowState } from './spaceRows.ts';
import { attachReorder, headerRow, row as spaceRow } from './spaceRows.ts';
import type { WatchStep } from './spaceWatches.ts';
import { watchedSpacesOf, watchSteps } from './spaceWatches.ts';
import { stackCardOf } from './stackCard.ts';
import type { GitInfo, ListedSpace } from './tree.ts';
import { viewBar } from './viewBar.ts';
import type { VisibilityResult, VisibilityState } from './visibility.ts';
import { advanceVisibility, initialVisibility } from './visibility.ts';
import type { WaitTimes } from './waitTimes.ts';
import { advanceWaitTimes, readWaitTimes, waitAge } from './waitTimes.ts';
import { failureNotification, runWatch } from './watchActions.ts';

// Herdr's runtime has the Web Crypto global, but its declarations do not name it.
declare const crypto: { randomUUID: () => string };

const checkMilliseconds = 250;

const ageMilliseconds = 60_000;

const waitTimesKey = 'wait.times';

const projectsFoldedKey = 'repos.folded';

const isSidebarMarked = (): boolean => readSection(shared) === 'sidebar';

const liveSpaceIds = (): string[] => spaces().map((space) => space.id);

const activeSpaceId = (): string | null => spaces().find((space) => space.active)?.id ?? null;

const topStripHeight = (): number =>
  layoutRoot().trafficLights === null ? spacing.small : controlSize.sidebarHeader;

const storage = {
  get: (key: string): string | null => localStorage.getItem(key),
  set: (key: string, value: string): void => {
    localStorage.setItem(key, value);
  },
};

export default class Spaces extends View {
  private readonly pullRetries = createPullRetryClient(
    { read: shared, write: setShared },
    crypto.randomUUID(),
    () => crypto.randomUUID(),
  );

  private readonly foldedProjects = foldedSet(projectsFoldedKey, storage);

  private readonly order = createOrderPublisher({ get: shared, set: setShared });

  private waitTimes: WaitTimes = readWaitTimes(storage.get(waitTimesKey));

  private readonly lastNeeds = new Map<string, KeptNeed>();

  private watches: SpaceWatches = emptySpaceWatches();

  private dataOwner: DataHost | null = null;

  private watched: CloseWatch = {
    focused: null,
    order: null,
    selection: readSpaceSelection(shared),
    pending: null,
  };

  private visibility: VisibilityState = initialVisibility(liveSpaceIds());

  private readonly drag = createSidebarDrag({
    liveIds: liveSpaceIds,
    liveSpaces: (state) => this.liveListedSpaces(state),
    projects: (state) => groupProjects(this.liveListedSpaces(state), this.foldedProjects),
    select: (id) => {
      runSpaceCommand(this.selectionDeps(), { name: 'space.select', args: { id } });
    },
  });

  private hovered: string | null = null;

  private cardClosedFor: string | null = null;

  private statuses: StatusRollup = { spaces: {}, tabs: {} };

  private cursor: string | null = null;

  private halfPage = 1;

  private lastHeight: number | null = null;

  private readonly scroll = ScrollHandle.new();

  private revealCursor = false;

  private revealedActive: string | null = null;

  private revealedIndex = -1;

  private marked = false;

  override close(): void {
    this.order.clear();
  }

  override init(_props: unknown, cx: AsyncContext): void {
    this.startChecks(cx);

    repeat(cx, ageMilliseconds, (timerCx) => {
      timerCx.notify();
    });

    this.listenForCommands(cx);

    this.dataOwner = startDataHost(cx);
  }

  override render(): Element {
    const palette = colors();
    const state = readDataState(shared, Date.now());

    this.statuses = rollupStatuses(spaces(), panes(), terminals());
    this.watches = readSpaceWatches(shared);
    this.visibility = this.advance(state);

    const listed = this.listedSpaces(state);
    const ids = liveSpaceIds();
    const order = this.planOrder(listed);

    this.followClose(order);
    this.followMark(isSidebarMarked());

    const model = this.currentModel(state, listed);
    const active = activeSpaceId();
    const footer = selectedFooter(state, model, active);
    const footerRows = footer === null ? [] : [footer];
    const topStrip = div().flex_none().h(topStripHeight());

    const switchLine = viewBar(storage, (cx) => {
      this.drag.endDrag();
      this.revealedActive = null;
      cx.notify();
    });

    const list = v_flex()
      .id('spaces-list')
      .flex_1()
      .min_h(0)
      .gap(spacing.xxsmall)
      .pb(spacing.xlarge)
      .overflow_y_scrollbar()
      .track_scroll(this.scroll)
      .mode('always')
      .on_size_change((size) => {
        this.halfPage = halfPageOf(size.height, rowHeight.small);

        const heightChanged = this.lastHeight !== size.height;

        this.lastHeight = size.height;

        if (heightChanged && this.revealedIndex >= 0) {
          this.scroll.scroll_to_item(this.revealedIndex);
        }
      })
      .on_mouse_up('left', (_event, cx) => {
        this.drag.endDrag();
        cx.notify();
      })
      .children(this.listRows(state, model, ids, active));

    return withTextRole(v_flex(), 'body')
      .size_full()
      .min_h(0)
      .bg(palette.chrome)
      .child(topStrip)
      .child(switchLine)
      .child(list)
      .children(footerRows);
  }

  private startChecks(cx: AsyncContext): void {
    if (checking()) {
      return;
    }

    repeat(cx, checkMilliseconds, (timerCx) => {
      this.pullRetries.settle(Date.now());
      this.checkWaits(timerCx);
    });
  }

  private followClose(order: SpaceOrder | null): void {
    const look = {
      focused: activeSpaceId(),
      order,
      selection: readSpaceSelection(shared),
      liveIds: liveSpaceIds(),
      now: Date.now(),
    };

    const step = closeFollowStep(this.watched, look);

    this.watched = step.watch;

    if (step.command !== null) {
      // A record here would bump the count the step reads, and a record naming the closed space is
      // ignored because its id is not live.
      run(step.command.name, step.command.args);
    }
  }

  private followMark(marked: boolean): void {
    if (!marked) {
      this.cursor = null;
    }

    if (marked && !this.marked) {
      this.revealCursor = true;
    }

    this.marked = marked;
  }

  private listenForCommands(cx: AsyncContext): void {
    const listen = (): void => {
      cx.spawn(async (taskCx) => {
        try {
          let command: string;

          try {
            command = await nextCommand();
          } catch {
            return;
          }

          this.applyCommand(command, taskCx);
        } finally {
          listen();
        }
      });
    };

    listen();
  }

  private selectionDeps(): SpaceSelectionDeps {
    return { run, get: shared, set: setShared, shown: activeSpaceId };
  }

  private readonly selectSpace = (id: string, cx: Context): void => {
    runSpaceCommand(this.selectionDeps(), { name: 'space.select', args: { id } });

    cx.notify();
  };

  private applyCommand(command: string, cx: Context): void {
    const action = listActionOf(command);

    if (action === null || !isSidebarMarked()) {
      return;
    }

    const state = readDataState(shared, Date.now());

    const result = moveCursor({
      shown: this.shownIds(state),
      cursor: this.cursor,
      active: activeSpaceId(),
      action,
      halfPage: this.halfPage,
    });

    this.cursor = result.cursor;
    this.revealCursor = true;

    if (result.select !== null) {
      runSpaceCommand(this.selectionDeps(), {
        name: 'space.select',
        args: { id: result.select },
      });
    }

    cx.notify();
  }

  private cursorAt(ids: readonly string[], active: string | null): string | null {
    if (!isSidebarMarked()) {
      return null;
    }

    return cursorRow(ids, this.cursor, active);
  }

  private advance(state: DataState): VisibilityResult {
    const spaceList = spaces();
    const paneList = panes();
    const at = placesOf(spaceList, paneList);

    return advanceVisibility(this.visibility, {
      spaces: spaceList.map((space) => ({ id: space.id, key: at[space.id]?.key ?? '' })),
      answered: answeredPlaces(state),
      time: Date.now(),
    });
  }

  private trackWaits(spaceList: SpaceInfo[], paneList: PaneInfo[], now: number): boolean {
    const statuses = rollupStatuses(spaceList, paneList, terminals()).spaces;
    const result = advanceWaitTimes(this.waitTimes, { statuses, active: activeSpaceId(), now });

    this.waitTimes = result.times;

    if (result.changed) {
      storage.set(waitTimesKey, JSON.stringify(result.times));
    }

    return result.changed;
  }

  private checkWaits(cx: Context): void {
    const spaceList = spaces();
    const paneList = panes();
    const waitsChanged = this.trackWaits(spaceList, paneList, Date.now());
    const state = readDataState(shared, Date.now());
    const result = this.advance(state);

    this.visibility = result;
    const order = this.planOrder(this.listedSpaces(state));

    this.order.flush();
    this.followClose(order);
    this.fireWatches(state, cx);

    if (result.changed || result.waiting || waitsChanged) {
      cx.notify();
    }
  }

  // Only the copy that holds the data lease acts, and it clears the watch before it runs the
  // action, so the watch fires once across every shown copy.
  private fireWatches(state: DataState, cx: Context): void {
    if (this.dataOwner?.isOwner() !== true) {
      return;
    }

    const watches = readSpaceWatches(shared);

    if (Object.keys(watches.watches).length === 0) {
      return;
    }

    const watched = watchedSpacesOf(state, spaces(), panes(), watches.watches);
    const steps = watchSteps(watches.watches, watched);

    if (steps.length === 0) {
      return;
    }

    const cleared = clearWatches(
      watches,
      steps.map((step) => step.spaceId),
    );

    writeSpaceWatches({ get: shared, set: setShared }, cleared);
    this.watches = cleared;

    for (const step of steps) {
      this.runWatchStep(step, cx);
    }

    cx.notify();
  }

  private runWatchStep(step: WatchStep, cx: Context): void {
    if (step.kind !== 'fire') {
      return;
    }

    cx.spawn(async () => {
      try {
        await runWatch({ exec, notify, agents }, step.target, step.action);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        notify(failureNotification(`Watch on PR #${step.target.pull} failed`, message));
      }
    });
  }

  private liveListedSpaces(state: DataState): ListedSpace[] {
    const spaceList = spaces();
    const paneList = panes();

    return spaceList.map((space) => {
      const place = placeOfSpace(space, paneList);

      return {
        space,
        git: gitInfoAt(state, place) ?? null,
        status: this.statuses.spaces[space.id] ?? null,
        place,
      };
    });
  }

  private listedSpaces(state: DataState): ListedSpace[] {
    return this.liveListedSpaces(state).filter((row) => this.visibility.shown.has(row.space.id));
  }

  private planOrder(listed: ListedSpace[]): SpaceOrder {
    const projects = groupProjects(listed, this.foldedProjects);

    return this.order.plan(projects, liveSpaceIds());
  }

  private currentModel(state: DataState, listed: ListedSpace[]): ListModel {
    return listModelOf({
      state,
      listed,
      folds: this.foldedProjects,
      view: readSidebarView(storage.get(sidebarViewKey)),
      lastNeeds: this.lastNeeds,
    });
  }

  private shownIds(state: DataState): string[] {
    return this.currentModel(state, this.listedSpaces(state)).ids;
  }

  private isWaiting(): boolean {
    return spaces().some((space) => !this.visibility.shown.has(space.id));
  }

  private rowState(
    model: RowModel,
    cursor: string | null,
    now: number,
    interaction: RowInteraction,
  ): RowState {
    const { space, status } = model.row;
    const waiting = { id: space.id, status, active: space.active };
    const watch = watchAt(this.watches, space.id);

    return {
      title: model.title,
      drag: this.drag.dragFor('space'),
      refused: this.drag.refused,
      cursor,
      age: waitAge(this.waitTimes, waiting, now),
      watch: watch === null ? null : watch.action,
      need: model.need,
      needPull: model.needPull,
      failed: model.failed,
      progress: stackProgressOf(model.stack),
      card: stackCardOf(model, model.title),
      cardClosedFor: this.cardClosedFor,
      setCardClosed: this.setCardClosed,
      links: spaceLinksOf(model),
      checkout: model.checkout,
      interaction,
    };
  }

  private draw(
    model: RowModel,
    ids: readonly string[],
    cursor: string | null,
    now: number,
  ): Element {
    const interaction: RowInteraction = {
      kind: 'select',
      select: this.selectSpace,
    };

    const state = this.rowState(model, cursor, now, interaction);

    return spaceRow(model.row, ids, state, model.pull, model.ticketTitle, model.project);
  }

  private drawProjectRow(
    model: RowModel,
    ids: readonly string[],
    cursor: string | null,
    now: number,
  ): Element {
    const interaction = this.drag.spaceInteraction();

    const state = this.rowState(model, cursor, now, interaction);

    return spaceRow(model.row, ids, state, model.pull, model.ticketTitle, null);
  }

  private drawMain(
    project: Project,
    model: RowModel,
    keys: readonly string[],
    cursor: string | null,
    now: number,
  ): Element {
    const main = model.row;
    const waiting = { id: main.space.id, status: main.status, active: main.space.active };

    const state: HeaderState = {
      drag: this.drag.dragFor('project'),
      refused: this.drag.refused,
      nameTooltip: this.drag.refusalTooltip(project),
      cursor,
      age: waitAge(this.waitTimes, waiting, now),
      hovered: this.hovered,
      reorder: this.drag.projectReorder(project),
      onHover: this.setHovered,
      toggleFold: this.toggleFold,
      links: spaceLinksOf(model),
      checkout: model.checkout,
      watch: watchAt(this.watches, main.space.id)?.action ?? null,
    };

    return headerRow(project, main, keys, state);
  }

  private readonly setHovered = (id: string, hovered: boolean, cx: Context): void => {
    this.hovered = hoveredAfter(this.hovered, id, hovered);
    cx.notify();
  };

  private readonly setCardClosed = (id: string, closed: boolean, cx: Context): void => {
    if (!closed && this.cardClosedFor !== id) {
      return;
    }

    this.cardClosedFor = closed ? id : null;
    cx.notify();
  };

  private readonly toggleFold = (key: string, cx: Context): void => {
    this.drag.endDrag();
    this.foldedProjects.toggle(key);
    cx.notify();
  };

  private readonly retryPull = (git: GitInfo, _cx: Context): void => {
    this.pullRetries.request(git.repo.key, Date.now());
  };

  private listRows(
    state: DataState,
    model: ListModel,
    ids: readonly string[],
    active: string | null,
  ): Element[] {
    this.drag.refreshProjectDrag(state);

    const cursor = this.cursorAt(model.ids, active);
    const now = Date.now();

    let cursorElement: Element | null = null;

    let activeElement: Element | null = null;

    const keepRow = (row: ListedSpace, element: Element): Element => {
      if (row.space.id === cursor) {
        cursorElement = element;
      }

      if (row.space.id === active) {
        activeElement = element;
      }

      return element;
    };

    const modelOf = (row: ListedSpace): RowModel => {
      const found = model.rows.get(row.space.id);

      if (found === undefined) {
        throw new Error(`No row model for space ${row.space.id}`);
      }

      return found;
    };

    if (model.view === 'inbox') {
      const elements = inboxRows({
        groups: model.groups,
        loading: this.isWaiting(),
        failed: model.failed,
        retry: this.retryPull,
        draw: (row) => keepRow(row, this.draw(modelOf(row), ids, cursor, now)),
      });

      this.showRows(elements, cursorElement, activeElement, active);

      return elements;
    }

    const keys = model.projects.map((project) => project.key);

    const elements = projectRows({
      projects: model.projects,
      loading: this.isWaiting(),
      draw: (row) => keepRow(row, this.drawProjectRow(modelOf(row), ids, cursor, now)),
      drawMain: (project, main) =>
        keepRow(main, this.drawMain(project, modelOf(main), keys, cursor, now)),
      foldDrag: (project) => {
        const drag = this.drag.dragFor('project');

        const drop =
          this.drag.refused === project.key ? 'refused' : dragLine(drag, project.key, keys);

        const nameTooltip = this.drag.refusalTooltip(project);

        return {
          dragged: drag.source === project.key && drag.over !== project.key,
          ...(drop === undefined ? {} : { drop }),
          ...(nameTooltip === undefined ? {} : { nameTooltip }),
        };
      },
      attachFoldDrag: (element, project) => {
        attachReorder(element, this.drag.projectReorder(project));
      },
      pullFailed: (git) => pullFailedAt(state, git),
      retryPull: this.retryPull,
      toggleFold: this.toggleFold,
      hovered: this.hovered,
      onHover: this.setHovered,
    });

    this.showRows(elements, cursorElement, activeElement, active);

    return elements;
  }

  // The scroll handle shows a direct child of the list by its index.
  private showRows(
    elements: readonly Element[],
    cursorElement: Element | null,
    activeElement: Element | null,
    active: string | null,
  ): void {
    const cursorIndex = cursorElement === null ? -1 : elements.indexOf(cursorElement);

    if (this.revealCursor && cursorIndex >= 0) {
      this.scroll.scroll_to_item(cursorIndex);
      this.revealCursor = false;
    }

    const activeIndex = activeElement === null ? -1 : elements.indexOf(activeElement);

    if (active === this.revealedActive && activeIndex === this.revealedIndex) {
      return;
    }

    this.revealedActive = active;
    this.revealedIndex = activeIndex;

    if (activeIndex >= 0) {
      this.scroll.scroll_to_item(activeIndex);
    }
  }
}
