import type { RowModel } from './listModel.ts';

export interface SpaceLinks {
  ticket: { id: string; url: string } | null;
  pull: { number: number; url: string } | null;
  branch: string | null;
}

const ticketLinkOf = (model: RowModel): SpaceLinks['ticket'] => {
  if (model.ticket === null) {
    return null;
  }

  return { id: model.ticket.id, url: model.ticket.url };
};

const pullLinkOf = (model: RowModel): SpaceLinks['pull'] => {
  const ownPull = model.ownPull;

  if (ownPull === null) {
    return null;
  }

  if (ownPull.url === null) {
    return null;
  }

  return { number: ownPull.number, url: ownPull.url };
};

export const spaceLinksOf = (model: RowModel): SpaceLinks => ({
  ticket: ticketLinkOf(model),
  pull: pullLinkOf(model),
  branch: model.row.git?.branch ?? null,
});
