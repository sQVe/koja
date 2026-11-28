import type { Context, Element } from 'gpui-kit';

import type { DataState } from '../../data/consumer.ts';
import { linkText, roleText, spaceFooter } from '../../kit/index.ts';
import type { SpaceFooterNeed } from '../../kit/index.ts';
import type { ThemeToken } from '../../kit/palette.ts';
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

const pullLinksOf = (pull: SpaceLinks['pull'], failed: boolean): Element[] => {
  if (pull === null) {
    return [];
  }

  const number = `#${pull.number}`;

  return [failed ? linkOf(number, pull.url, 'muted') : linkOf(number, pull.url)];
};

// The links line leads with the project, which the footer's title does not name unless the space
// is the project's main one.
const projectLinksOf = (rowModel: RowModel, links: Element[]): Element[] => {
  if (links.length === 0 || rowModel.project === rowModel.title) {
    return links;
  }

  return [roleText('detail', rowModel.project), ...links];
};

const needOf = (rowModel: RowModel): SpaceFooterNeed | undefined => {
  if (rowModel.need === null) {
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
  const need = needOf(rowModel);

  return spaceFooter({
    title: rowModel.title,
    ...(progress === null ? {} : { progress }),
    ...(need === undefined ? {} : { need }),
    links: projectLinksOf(rowModel, [
      ...ticketLinksOf(links.ticket),
      ...pullLinksOf(links.pull, rowModel.failed),
    ]),
  });
};
