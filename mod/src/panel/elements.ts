/**
 * Turns the tree of the panel into the elements `$.ui.resolve(e)` hands a `ui.render` hook. The press of
 * a button is given to the caller as data (`PanelAction`); this
 * file sends nothing, calls no tool and opens nothing. Pure: no `$`; the resolved element functions come in.
 */

import type { PanelAction, PanelNode, PanelText } from './tree.js';

/** The element functions of a `Pane`, as far as the panel uses them. */
export interface PaneElements {
  Box(props: Record<string, unknown>): unknown;
  Text(props: Record<string, unknown>): unknown;
  Link(props: Record<string, unknown>): unknown;
  Button(props: Record<string, unknown>): unknown;
  Progress(props: Record<string, unknown>): unknown;
  Input(props: Record<string, unknown>): unknown;
  Select(props: Record<string, unknown>): unknown;
}

export interface PanelHandlers {
  /** A button was pressed: what it stands for. */
  readonly press: (action: PanelAction) => void;
  /** A field of an editor was typed in or picked: its name and the whole text or the value picked. */
  readonly edit: (field: string, value: string) => void;
}

function textElement(elements: PaneElements, node: PanelText): unknown {
  return elements.Text({
    ...node.props,
    children: node.children.map((child) =>
      typeof child === 'string'
        ? child
        : child.type === 'Link'
          ? elements.Link({ href: child.href, label: child.label })
          : textElement(elements, child),
    ),
  });
}

export function panelElements(
  elements: PaneElements,
  node: PanelNode,
  handlers: PanelHandlers,
): unknown {
  switch (node.type) {
    case 'Text':
      return textElement(elements, node);
    case 'Box':
      return elements.Box({
        ...node.props,
        children: node.children.map((child) => panelElements(elements, child, handlers)),
      });
    case 'Button':
      return elements.Button({
        ...node.props,
        ...(node.children.length === 0
          ? {}
          : {
              children: node.children.map((child) => textElement(elements, child)),
            }),
        onPress: () => handlers.press(node.action),
      });
    case 'Progress':
      return elements.Progress({ ...node.props });
    case 'Input':
      return elements.Input({
        ...node.props,
        onInput: (value: string) => handlers.edit(node.field, value),
        onSubmit: (value: string) => handlers.edit(node.field, value),
      });
    case 'Select':
      return elements.Select({
        ...node.props,
        options: node.options.map((option) => ({ ...option })),
        onSelect: (value: string) => handlers.edit(node.field, value),
      });
  }
}
