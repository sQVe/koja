import type { Context, Element } from 'gpui-kit';

import type { DataState } from '../../data/consumer.ts';
import { linkText, roleText, spaceFooter } from '../../kit/index.ts';
import type { SpaceFooterNeed } from '../../kit/index.ts';
import type { ThemeToken } from '../../kit/palette.ts';
import type { SpaceFooterOptions } from '../../kit/spaceFooter.ts';
import type { ListModel, RowModel } from './listModel.ts';
import { stackProgressOf } from './progress.ts';
import type { SpaceLinks } from './spaceLinks.ts';
import { spaceLinksOf } from './spaceLinks.ts';

const linkOf = (text: string, url: string, color?: ThemeToken): Element =>
  linkText(text, undefined, color).on_click((_event, cx: Context) => {
    cx.open_url(url);
  });

const ticketLinksOf = (ticket: SpaceLinks['ticket']): Element[] => {
  if (ticket === null) {
    return [];
  }

  return [linkOf(ticket.id, ticket.url)];
};

const ownLineOf = (rowModel: RowModel): SpaceFooterOptions['pull'] => {
  const ownPull = rowModel.ownPull;

  if (ownPull === null || rowModel.ownStatus === null) {
    return undefined;
  }

  if (ownPull.url === null) {
    return undefined;
  }

  const number = `#${ownPull.number}`;
  const text = rowModel.failed ? `Last known: ${number}` : number;
  const link = rowModel.failed ? linkOf(text, ownPull.url, 'muted') : linkOf(text, ownPull.url);
  const muted = rowModel.failed ? { muted: true } : {};

  return { link, status: rowModel.ownStatus, ...muted };
};

// The links line leads with the project, which the footer's title does not name unless the space
// is the project's main one. A moved PR link still keeps the project on its own line.
const projectLinksOf = (rowModel: RowModel, links: Element[], hasPull: boolean): Element[] => {
  if (links.length === 0 && !hasPull) {
    return links;
  }

  if (rowModel.project === rowModel.title) {
    return links;
  }

  return [roleText('detail', rowModel.project), ...links];
};

const stackOf = (rowModel: RowModel, ownPull: number | null): SpaceFooterNeed | undefined => {
  if (rowModel.need === null || rowModel.needPull === null) {
    return undefined;
  }

  if (rowModel.needPull === ownPull) {
    return undefined;
  }

  const muted = rowModel.failed ? { muted: true } : {};

  return { work: rowModel.need, pull: rowModel.needPull, ...muted };
};

export const selectedFooter = (
  state: DataState,
  model: ListModel,
  activeId: string | null,
): Element | null => {
  if (state.kind === 'unavailable' || activeId === null) {
    return null;
  }

  const rowModel = model.rows.get(activeId);

  if (rowModel === undefined) {
    return null;
  }

  const progress = stackProgressOf(rowModel.stack);
  const links = spaceLinksOf(rowModel);
  const ownLine = ownLineOf(rowModel);
  const stack = stackOf(rowModel, rowModel.ownPull?.number ?? null);

  return spaceFooter({
    title: rowModel.title,
    ...(progress === null ? {} : { progress }),
    ...(ownLine === undefined ? {} : { pull: ownLine }),
    ...(stack === undefined ? {} : { stack }),
    links: projectLinksOf(rowModel, ticketLinksOf(links.ticket), rowModel.ownPull !== null),
  });
};
