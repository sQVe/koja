import type { Context, Element } from 'gpui-kit';

import { markSize, sidebarSize, spacing, stateLine, toggleButton } from '../../kit/index.ts';

// A failed read belongs to the project or the Inbox group above it, so its line starts at that
// header's text and leaves the mark column to the rows.
export type PullErrorStart = 'project' | 'group';

const text = 'Could not read PRs';

const startOf = (start: PullErrorStart): number =>
  start === 'project'
    ? sidebarSize.rowContentInset + markSize.slot + spacing.small
    : sidebarSize.rowContentInset;

export const pullErrorRow = (start: PullErrorStart, onRetry: (cx: Context) => void): Element => {
  const retry = toggleButton({ label: 'Retry', active: false }).on_click((_event, cx) => {
    cx.stop_propagation();
    onRetry(cx);
  });

  return stateLine({ kind: 'error', text, paddingStart: startOf(start), action: retry });
};
