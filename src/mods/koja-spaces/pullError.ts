import type { Context, Element } from 'gpui-kit';

import { dialogButton, markSize, sidebarSize, spacing, stateLine } from '../../kit/index.ts';

// A failed read belongs to the project or the Inbox group above it, so its line starts at that
// header's text and leaves the mark column to the rows.
export type PullErrorStart = 'project' | 'group';

const startOf = (start: PullErrorStart): number =>
  start === 'project'
    ? sidebarSize.rowContentInset + markSize.slot + spacing.small
    : sidebarSize.rowContentInset;

const textOf = (projects: string[] | undefined): string => {
  if (projects === undefined) {
    return 'Could not read PRs. Showing the last known facts.';
  }

  return `Could not read PRs for ${projects.join(', ')}. Showing the last known facts.`;
};

export const pullErrorRow = (
  start: PullErrorStart,
  onRetry: (cx: Context) => void,
  projects?: string[],
): Element => {
  const retry = dialogButton({ kind: 'outline', label: 'Retry' }).on_click((_event, cx) => {
    cx.stop_propagation();
    onRetry(cx);
  });

  return stateLine({
    kind: 'error',
    text: textOf(projects),
    paddingStart: startOf(start),
    action: retry,
    wrap: true,
  });
};
