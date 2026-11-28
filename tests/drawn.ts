export type DrawnElementKind = 'element' | 'image' | 'svg';

// The mark of a handle `drawn()` made. Its value stays private, so no lookalike can forge it.
const drawnBrand = { drawnHandle: true } as const;

export interface DrawnElement {
  drawn: typeof drawnBrand;
  kind: DrawnElementKind;
  kids: DrawnElement[];
  path: string | null;
  spins: boolean;
  texts: string[];
  tooltipText: string | null;
  textColors: string[];
  backgroundColors: string[];
  borderColors: string[];
  isDisabled: boolean;
  clickHandlers: ((event: unknown, cx: unknown) => void)[];
  keyHandlers: ((event: { key: string }, cx: unknown) => void)[];
  sizeHandlers: ((size: { width: number; height: number }, cx: unknown) => void)[];
  mouseHandlers: Record<string, ((event: unknown, cx: unknown) => void)[]>;
  hoverHandlers: ((hovered: boolean, cx: unknown) => void)[];
  styles: Record<string, unknown[]>;
}

const addChild = (parent: DrawnElement, child: unknown): void => {
  if (typeof child === 'string') {
    parent.texts.push(child);
  } else {
    parent.kids.push(child as DrawnElement);
  }
};

const hasText = (element: DrawnElement, text: string): boolean =>
  Array.isArray(element.texts) && element.texts.includes(text);

export const drawn = (
  path: string | null = null,
  kind: DrawnElementKind = 'element',
): DrawnElement => {
  const element: DrawnElement = {
    drawn: drawnBrand,
    kind,
    kids: [],
    path,
    spins: false,
    texts: [],
    tooltipText: null,
    textColors: [],
    backgroundColors: [],
    borderColors: [],
    isDisabled: false,
    clickHandlers: [],
    keyHandlers: [],
    sizeHandlers: [],
    mouseHandlers: {},
    hoverHandlers: [],
    styles: {},
  };

  const handle: DrawnElement = new Proxy(element, {
    get: (target, key) => {
      if (key === 'then') {
        return undefined;
      }

      if (key in target) {
        return target[key as keyof DrawnElement];
      }

      return (...args: unknown[]) => {
        if (key === 'child') {
          addChild(target, args[0]);
        }

        if (key === 'children') {
          for (const child of (args[0] as unknown[] | undefined) ?? []) {
            addChild(target, child);
          }
        }

        if (key === 'tooltip') {
          target.tooltipText = String(args[0]);
        }

        if (key === 'text_color') {
          target.textColors.push(String(args[0]));
        }

        if (key === 'bg') {
          target.backgroundColors.push(String(args[0]));
        }

        if (key === 'border_color') {
          target.borderColors.push(String(args[0]));
        }

        if (key === 'disabled') {
          target.isDisabled = args[0] === true;
        }

        if (key === 'on_click') {
          target.clickHandlers.push(args[0] as (event: unknown, cx: unknown) => void);
        }

        if (key === 'on_key_down') {
          target.keyHandlers.push(args[0] as DrawnElement['keyHandlers'][number]);
        }

        if (key === 'on_size_change') {
          target.sizeHandlers.push(args[0] as DrawnElement['sizeHandlers'][number]);
        }

        if (key === 'on_mouse_down' || key === 'on_mouse_up') {
          const name = `${key}:${String(args[0])}`;
          const handlers = target.mouseHandlers[name] ?? [];

          handlers.push(args[1] as (event: unknown, cx: unknown) => void);
          target.mouseHandlers[name] = handlers;
        }

        if (key === 'on_hover') {
          target.hoverHandlers.push(args[0] as DrawnElement['hoverHandlers'][number]);
        }

        if (key === 'spin') {
          target.spins = true;
        }

        target.styles[String(key)] = args;

        return handle;
      };
    },
  });

  return handle;
};

export const drawnTree = (elements: DrawnElement[]): DrawnElement => {
  const root = drawn();

  root.kids.push(...elements);

  return root;
};

const isDrawn = (value: unknown): value is DrawnElement =>
  typeof value === 'object' &&
  value !== null &&
  (value as Partial<DrawnElement>).drawn === drawnBrand;

export const descendants = (element: DrawnElement): DrawnElement[] => [
  element,
  ...element.kids.filter(isDrawn).flatMap(descendants),
];

export const drawnTexts = (element: DrawnElement): string[] =>
  descendants(element).flatMap((part) => part.texts);

const clickables = (element: DrawnElement): DrawnElement[] =>
  descendants(element).filter((part) => part.clickHandlers.length > 0);

export const clickablesWithText = (element: DrawnElement, text: string): DrawnElement[] =>
  clickables(element).filter((part) => drawnTexts(part).includes(text));

export const elementsWithBorder = (element: DrawnElement, color: string): DrawnElement[] =>
  descendants(element).filter((part) => part.borderColors.at(-1) === color);

export const elementsWithSizeHandler = (element: DrawnElement): DrawnElement[] =>
  descendants(element).filter((part) => part.sizeHandlers.length > 0);

export const drawnIcons = (element: DrawnElement): string[] =>
  descendants(element)
    .map((part) => part.path?.split('/').at(-1) ?? null)
    .filter((name): name is string => name !== null);

export const spinning = (element: DrawnElement): boolean =>
  descendants(element).some((part) => part.spins);

export const elementWithTooltip = (element: DrawnElement): DrawnElement | null =>
  descendants(element).find((part) => part.tooltipText !== null) ?? null;

export const drawnTooltips = (element: DrawnElement): string[] =>
  descendants(element)
    .map((part) => part.tooltipText)
    .filter((tooltip): tooltip is string => tooltip !== null);

export const numberStyle = (element: DrawnElement | undefined, style: string): number => {
  const value = element?.styles[style]?.[0];

  if (typeof value !== 'number') {
    throw new TypeError(`The drawn element has no ${style} style.`);
  }

  return value;
};

export const tipRow = (layer: DrawnElement): number =>
  numberStyle(layer, 'top') + (numberStyle(layer, 'h') - 1) / 2;

export const elementWithText = (element: DrawnElement, text: string): DrawnElement | null =>
  descendants(element).find((part) => hasText(part, text)) ?? null;

// The element that holds the text as a direct child, such as a heading around its label.
export const elementAroundText = (element: DrawnElement, text: string): DrawnElement | null =>
  descendants(element).find(
    (part) => Array.isArray(part.kids) && part.kids.some((kid) => hasText(kid, text)),
  ) ?? null;

const inheritedTextColor = (
  element: DrawnElement,
  text: string,
  inherited: string | null,
): string | null => {
  const own = Array.isArray(element.textColors)
    ? (element.textColors.at(-1) ?? inherited)
    : inherited;

  if (hasText(element, text)) {
    return own;
  }

  for (const kid of element.kids) {
    const found = inheritedTextColor(kid, text, own);

    if (found !== null) {
      return found;
    }
  }

  return null;
};

// The color a label is drawn in: its nearest text_color, on itself or an ancestor.
export const textColorOf = (element: DrawnElement, text: string): string | null =>
  inheritedTextColor(element, text, null);

export const elementsWithStyle = (element: DrawnElement, style: string): DrawnElement[] =>
  descendants(element).filter((part) => part.styles[style] !== undefined);

export const elementsWithId = (element: DrawnElement, id: string): DrawnElement[] =>
  elementsWithStyle(element, 'id').filter((part) => part.styles['id']?.[0] === id);

export const elementWithIcon = (element: DrawnElement, name: string): DrawnElement | null =>
  descendants(element).find((part) => part.path?.split('/').at(-1) === name) ?? null;

export const clickablesWithIcon = (element: DrawnElement, name: string): DrawnElement[] =>
  clickables(element).filter((part) => elementWithIcon(part, name) !== null);

export const keyDown = (element: DrawnElement, event: { key: string }, cx: unknown): void => {
  for (const handler of element.keyHandlers) {
    handler(event, cx);
  }
};

const quietContext = { stop_propagation: () => undefined };

export const click = (element: DrawnElement, context: unknown = quietContext): void => {
  element.clickHandlers[0]?.({}, context);
};

const dispatchMouse = (
  element: DrawnElement,
  name: string,
  cx: unknown,
  event: unknown = {},
): void => {
  for (const handler of element.mouseHandlers[name] ?? []) {
    handler(event, cx);
  }
};

// A left press and release on the element alone; the fake does not pass events to parents.
export const press = (element: DrawnElement, cx: unknown): void => {
  dispatchMouse(element, 'on_mouse_down:left', cx);
  dispatchMouse(element, 'on_mouse_up:left', cx);
};

// A right press at a window point, as Herdr reports it; the fake does not pass events to parents.
export const rightPressAt = (
  element: DrawnElement,
  position: { x: number; y: number },
  cx: unknown,
): void => {
  dispatchMouse(element, 'on_mouse_down:right', cx, { button: 'right', click_count: 1, position });
};

// A right press on the element alone; the fake does not pass events to parents.
export const rightPress = (element: DrawnElement, cx: unknown): void => {
  rightPressAt(element, { x: 0, y: 0 }, cx);
};

// The pointer leaving the element alone; the fake does not pass events to parents.
export const hoverOut = (element: DrawnElement, cx: unknown): void => {
  for (const handler of element.hoverHandlers) {
    handler(false, cx);
  }
};

export const openedUrls = (element: DrawnElement, text: string): string[] => {
  const link = clickablesWithText(element, text).find((part) => part.texts.includes(text));

  if (link === undefined) {
    throw new Error(`The element draws no ${text} link.`);
  }

  const opened: string[] = [];

  click(link, {
    open_url: (url: string) => {
      opened.push(url);
    },
  });

  return opened;
};

export const elementsWithMouseHandlers = (element: DrawnElement): DrawnElement[] =>
  descendants(element).filter((part) => Object.keys(part.mouseHandlers).length > 0);
