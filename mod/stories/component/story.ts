/**
 * The story of the card component: one element of the gallery with the data sets of `fixtures.ts`,
 * drawn through the component of the mod (mod/src/card: `contextOf`, `componentTree`), the same
 * code the band above the prompt draws with.
 */

import type { CardStory } from '../catalog.js';
import { contextOf } from '../../src/card/context.js';
import type { Deck } from '../../src/card/deck.js';
import type { CardSpec, ComponentBox, RenderBase } from '../../src/card/types.js';
import { componentTree } from '../../src/card/view.js';
import { galleryCustoms } from './customs.js';
import { COMPONENT_DATASETS } from './fixtures.js';

export { contextOf };

export const COMPONENT_STORY: CardStory = {
  id: 'card-component',
  kind: 'card',
  name: 'Card · component',
  description:
    'One reusable card: an icon and a colour of a role, a title row and a context row with a rule, a status badge, chips, a grid, a table, names, a bar, a chart, a list to choose from, details, buttons that carry their actions as data, a queue ‹ 1/3 ›, a compact form of one line.',
  site: 'AbovePrompt',
  datasets: COMPONENT_DATASETS,
  render: (deck: Deck, card: CardSpec, base: RenderBase): ComponentBox =>
    componentTree(card, contextOf(deck, card, base)),
  customs: galleryCustoms,
};
