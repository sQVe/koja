import { h_flex } from 'gpui-base';
import type { Element } from 'gpui-kit';
import { div } from 'gpui-kit';

import { hoverCard, hoverCardHeight } from './hoverCard.ts';
import { icon } from './icon.ts';
import { listRow } from './listRow.ts';
import { hoverCardSize, spacing } from './size.ts';
import { stackProgress } from './stackProgress.ts';
import { statusMark } from './statusMark.ts';
import { roleText } from './textRole.ts';
import { colors } from './theme.ts';
import type { WorkNeed } from './workIcon.ts';
import { emptyWorkSlot, workIcon } from './workIcon.ts';

export interface StackCardPull {
  number: number | null;
  ticket: string | null;
  title: string;
  checkedOut: boolean;
  merged: boolean;
  end: WorkNeed | 'draft' | 'closed' | null;
}

export interface StackCardModel {
  title: string;
  project: string;
  pulls: StackCardPull[];
}

const lineLayout = (): Element => h_flex().flex_1().min_w(0).gap(spacing.small).items_center();

const cardLine = (start: Element, end: string | null): Element => {
  const line = lineLayout().child(start.flex_1());

  if (end !== null) {
    line.child(roleText('detail', end));
  }

  return line;
};

const pullNumber = (number: number | null): Element =>
  number === null
    ? div().w(hoverCardSize.pullColumn)
    : roleText('detail', `#${number}`, 'muted').w(hoverCardSize.pullColumn);

const ticketLabel = (ticket: string | null): Element =>
  ticket === null
    ? div().w(hoverCardSize.ticketColumn)
    : roleText('detail', ticket).w(hoverCardSize.ticketColumn);

const layerMark = (pull: StackCardPull): Element => {
  if (pull.checkedOut) {
    return icon('git-branch', 'small');
  }

  if (pull.merged) {
    return icon('check', 'small').text_color(colors().dim);
  }

  return statusMark(null);
};

const isQuietEnd = (end: StackCardPull['end']): end is 'draft' | 'closed' =>
  end === 'draft' || end === 'closed';

const layerEnd = (pull: StackCardPull): Element => {
  if (pull.end === null) {
    return emptyWorkSlot();
  }

  if (isQuietEnd(pull.end)) {
    return roleText('detail', pull.end, 'muted');
  }

  return workIcon(pull.end);
};

const isMuted = (pull: StackCardPull): boolean => pull.merged || isQuietEnd(pull.end);

// The ticket column takes its width from every row, so it draws only when a row has a ticket.
const layerLabel = (pull: StackCardPull, withTicket: boolean): Element => {
  const title = div().flex_1().min_w(0).truncate().child(pull.title);
  const label = lineLayout().child(pullNumber(pull.number));

  if (withTicket) {
    label.child(ticketLabel(pull.ticket));
  }

  return label.child(title);
};

const layerRow = (pull: StackCardPull, withTicket: boolean): Element =>
  listRow({
    size: 'small',
    inset: false,
    state: 'normal',
    muted: isMuted(pull),
    start: layerMark(pull),
    label: layerLabel(pull, withTicket),
    end: [layerEnd(pull)],
  });

const drawsTicketColumn = (model: StackCardModel): boolean =>
  model.pulls.some((pull) => pull.ticket !== null);

const bodyRows = (model: StackCardModel): Element[] => {
  const withTicket = drawsTicketColumn(model);

  return model.pulls.map((pull) => layerRow(pull, withTicket));
};

const cardTitle = (model: StackCardModel): Element =>
  roleText('title', model.title).tooltip(model.title);

export const stackCardHeight = (model: StackCardModel): number =>
  hoverCardHeight(bodyRows(model).length);

const mergedCount = (pulls: StackCardPull[]): number => pulls.filter((pull) => pull.merged).length;

export const stackCard = (model: StackCardModel): Element =>
  hoverCard({
    header: cardLine(cardTitle(model), model.project),
    body: bodyRows(model),
    footer: cardLine(
      stackProgress({
        merged: mergedCount(model.pulls),
        total: model.pulls.length,
        label: 'merged',
      }),
      null,
    ),
  });
