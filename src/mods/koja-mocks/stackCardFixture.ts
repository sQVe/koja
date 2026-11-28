import type { StackCardModel } from '../../kit/index.ts';

type StackCardFixture = Omit<StackCardModel, 'title'>;

const dataLayerPull = 502;

export const stackCardFixture: StackCardFixture = {
  project: 'koja',
  pulls: [
    {
      number: dataLayerPull,
      ticket: null,
      title: 'Data layer',
      checkedOut: false,
      merged: true,
      end: null,
    },
    {
      number: 507,
      ticket: 'ME-1035',
      title: 'Stack panel',
      checkedOut: false,
      merged: false,
      end: 'merge',
    },
    {
      number: 509,
      ticket: 'ME-1036',
      title: 'Row menu',
      checkedOut: false,
      merged: false,
      end: 'review',
    },
    {
      number: 511,
      ticket: 'ME-1037',
      title: 'Narrow rail',
      checkedOut: false,
      merged: false,
      end: 'draft',
    },
    {
      number: 512,
      ticket: 'ME-1038',
      title: 'Keys',
      checkedOut: false,
      merged: false,
      end: 'draft',
    },
    {
      number: 514,
      ticket: 'ME-1031',
      title: 'Tau workflow sidebar',
      checkedOut: true,
      merged: false,
      end: null,
    },
  ],
  total: 6,
};

export const stackCardProgress = {
  merged: stackCardFixture.pulls.filter((pull) => pull.merged).length,
  total: stackCardFixture.total,
};
