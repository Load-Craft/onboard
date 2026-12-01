/** The elements of a card's tree: a press of a button hands its id to `press`. */

import type { CardElements } from '../view/card.js';
import type { ComponentNode } from './types.js';

export function componentElements(
  elements: CardElements,
  node: ComponentNode,
  press: (id: string) => unknown,
): unknown {
  switch (node.type) {
    case 'Text':
      return elements.Text({ ...node.props, children: [...node.children] });
    case 'Box':
      return elements.Box({
        ...node.props,
        children: node.children.map((child) => componentElements(elements, child, press)),
      });
    case 'Button':
      return elements.Button({
        key: node.key,
        label: node.label,
        ...(node.hotkey === undefined ? {} : { hotkey: node.hotkey }),
        ...(node.plain ? { plain: true } : {}),
        ...(node.dimColor === undefined ? {} : { dimColor: node.dimColor }),
        ...(node.tone === 'primary' ? { variant: 'primary' } : {}),
        // A button takes no colour of its own: the label is a child with the colour of the tone.
        ...(node.tone === 'danger'
          ? { children: [elements.Text({ color: 'error', children: [node.label] })] }
          : {}),
        ...(node.autoFocus === undefined ? {} : { autoFocus: node.autoFocus }),
        onPress: () => press(node.id),
      });
  }
}
