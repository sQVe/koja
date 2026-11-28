import type { Context, Element } from 'gpui-kit';

import { stateLine, toggleButton } from '../../kit/index.ts';

export const pullErrorText = 'Could not read PRs';

export const pullErrorRow = (text: string, onRetry: (cx: Context) => void): Element => {
  const retry = toggleButton({ label: 'Retry', active: false }).on_click((_event, cx) => {
    cx.stop_propagation();
    onRetry(cx);
  });

  return stateLine({ kind: 'error', text, action: retry });
};
