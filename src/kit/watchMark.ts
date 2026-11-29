import type { Element } from 'gpui-kit';

import { icon, iconSlot } from './icon.ts';
import type { WatchAction } from './space/watches.ts';
import { watchActionLabels } from './space/watches.ts';
import { colors } from './theme.ts';

// The eye shares the work icon's slot, so a row's right end keeps one rhythm with or without a
// watch.
export const watchMark = (action: WatchAction): Element => {
  const label = `When ready to merge: ${watchActionLabels[action].toLowerCase()}`;
  const glyph = icon('eye', 'small').text_color(colors().muted);

  return iconSlot(glyph).tooltip(label).accessibility_label(label);
};
