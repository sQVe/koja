import type { Context, Element } from 'gpui-kit';

import type { DataState } from '../../data/consumer.ts';
import { linkText, spaceFooter } from '../../kit/index.ts';
import type { SpaceFooterNeed } from '../../kit/index.ts';
import type { ThemeToken } from '../../kit/palette.ts';
import type { SpaceFooterOptions, SpaceFooterPlace } from '../../kit/spaceFooter.ts';
import { workNeedLabel } from '../../kit/workNeed.ts';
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

// The project keeps its own line even when the space has no ticket and no PR.
const placeOf = (rowModel: RowModel): SpaceFooterPlace => ({
  project: rowModel.project,
  space: rowModel.row.space.name,
});

const stackOf = (rowModel: RowModel, ownPull: number | null): SpaceFooterNeed | undefined => {
  if (rowModel.need === null || rowModel.needPull === null) {
    return undefined;
  }

  const ownNamesNeed =
    rowModel.needPull === ownPull && rowModel.ownStatus === workNeedLabel(rowModel.need);

  if (ownNamesNeed) {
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
    ...(progress === null ? {} : { progress: { ...progress, muted: rowModel.failed } }),
    ...(ownLine === undefined ? {} : { pull: ownLine }),
    ...(stack === undefined ? {} : { stack }),
    place: placeOf(rowModel),
    links: ticketLinksOf(links.ticket),
  });
};
