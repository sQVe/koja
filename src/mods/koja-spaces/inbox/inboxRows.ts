import type { Context, Element } from 'gpui-kit';

import { detailText, sectionHeader, sidebarSize } from '../../../kit/index.ts';
import { groupedList } from '../groupedList.ts';
import type { InboxGroup } from '../inbox.ts';
import type { FailedRead } from '../listModel.ts';
import type { ShownRow } from '../projects.ts';
import { pullErrorRow } from '../pullError.ts';
import type { GitInfo, ListedSpace } from '../tree.ts';

export interface InboxRowsHost {
  groups: InboxGroup[];
  loading: boolean;
  failed: FailedRead[];
  retry: (git: GitInfo, cx: Context) => void;
  draw: (row: ListedSpace, project: string) => Element;
}

const groupHeader = (group: InboxGroup): Element =>
  sectionHeader({
    label: group.label,
    size: 'default',
    detail: [detailText(String(group.spaces.length))],
    paddingStart: sidebarSize.rowContentInset,
  }).id(`inbox-${group.id}`);

const inboxRow = (entry: ShownRow, host: InboxRowsHost): Element =>
  host.draw(entry.row, entry.project);

const groupBlock = (group: InboxGroup, host: InboxRowsHost): Element[] => [
  groupHeader(group),
  ...group.spaces.map((entry) => inboxRow(entry, host)),
];

const retryFailed = (host: InboxRowsHost, cx: Context): void => {
  for (const entry of host.failed) {
    host.retry(entry.git, cx);
  }
};

const failedLine = (host: InboxRowsHost): Element[] => {
  if (host.failed.length === 0) {
    return [];
  }

  const projects = host.failed.map((entry) => entry.name);

  return [
    pullErrorRow(
      'group',
      (cx) => {
        retryFailed(host, cx);
      },
      projects,
    ),
  ];
};

export const inboxRows = (host: InboxRowsHost): Element[] => {
  const blocks = host.groups.map((group) => groupBlock(group, host));
  const line = failedLine(host);

  if (line.length === 0) {
    return groupedList(blocks, host.loading);
  }

  const [first = [], ...rest] = blocks;

  return groupedList([[...line, ...first], ...rest], host.loading);
};
