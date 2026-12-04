// Vitest file (*.spec.ts: see series.spec.ts).
//
// The elements of the panel: a button hands its action to the caller as data when pressed, a Progress is
// made as it is, and nothing else is made of the tree: no other callback, no call.
import { describe, expect, it } from 'vitest';

import { panelElements, type PaneElements } from '../../src/panel/elements.js';
import { shellTree, type Block } from '../../src/panel/shell.js';
import type { PanelNode } from '../../src/panel/tree.js';

interface Made {
  readonly kind: string;
  readonly props: Record<string, unknown>;
}

function recorder(): { elements: PaneElements; made: Made[] } {
  const made: Made[] = [];
  const make =
    (kind: string) =>
    (props: Record<string, unknown>): unknown => {
      const element = { kind, props };
      made.push(element);
      return element;
    };
  return {
    made,
    elements: {
      Box: make('Box'),
      Text: make('Text'),
      Link: make('Link'),
      Button: make('Button'),
      Progress: make('Progress'),
      Input: make('Input'),
      Select: make('Select'),
    },
  };
}

const block: Block = {
  section: 'docs',
  title: 'Docs',
  summary: '2',
  refreshing: true,
  state: 'rows',
  header: 'H',
  rows: [
    {
      key: 'v1',
      cells: 'one',
      details: [],
      actions: [{ act: 'importDocs', hotkey: 'i', text: 'puts it' }],
    },
    { key: 'v2', cells: 'two', details: [], actions: [] },
  ],
};

describe('panelElements', () => {
  const tree = shellTree({
    locale: 'en',
    columns: 116,
    rows: 22,
    place: { group: 'p', section: 2 },
    blocks: [block],
  });

  it('gives a press of a button to the caller as the action the button stands for', () => {
    const { elements, made } = recorder();
    const pressed: unknown[] = [];
    panelElements(elements, tree, {
      press: (action) => pressed.push(action),
      edit: () => {},
    });
    const buttons = made.filter((item) => item.kind === 'Button');
    for (const item of buttons) {
      expect(typeof item.props['onPress']).toBe('function');
      (item.props['onPress'] as () => void)();
    }
    expect(pressed).toContainEqual({ do: 'group', group: 'u' });
    expect(pressed).toContainEqual({ do: 'refresh' });
    expect(pressed).toContainEqual({ do: 'close' });
    expect(pressed).toContainEqual({ do: 'full' });
    expect(pressed).toContainEqual({ do: 'act', act: 'importDocs' });
    expect(pressed).toContainEqual({ do: 'open', section: 'docs', item: 'v1' });
    expect(pressed).toHaveLength(buttons.length);
  });

  it('sets no callback but onPress', () => {
    const { elements, made } = recorder();
    panelElements(elements, tree, { press: () => {}, edit: () => {} });
    for (const item of made) {
      for (const [name, value] of Object.entries(item.props)) {
        if (typeof value === 'function') expect(name, `${item.kind}.${name}`).toBe('onPress');
      }
    }
  });

  it('draws no Progress: its surface text is English, so a section being read says so in a dim Text', () => {
    const { elements, made } = recorder();
    panelElements(elements, tree, { press: () => {}, edit: () => {} });
    expect(made.find((item) => item.kind === 'Progress')).toBeUndefined();
  });

  it('draws the active tab as a normal button and the others plain, dim, with no hotkey', () => {
    const { elements, made } = recorder();
    panelElements(elements, tree, { press: () => {}, edit: () => {} });
    const find = (key: string) =>
      made.find((item) => item.kind === 'Button' && item.props['key'] === key);
    expect(find('group:p')?.props).toMatchObject({
      label: 'Project',
      hotkey: 'p',
    });
    expect(find('group:p')?.props['plain']).toBeUndefined();
    expect(find('group:b')?.props).toMatchObject({
      label: 'Build',
      plain: true,
      dimColor: true,
    });
    expect(find('group:b')?.props['hotkey']).toBeUndefined();
  });

  it('draws a link as a Link element inside a Text, with its address and label, and no callback', () => {
    const { elements, made } = recorder();
    const withLink = shellTree({
      locale: 'en',
      columns: 116,
      rows: 22,
      place: { group: 'p', section: 2 },
      blocks: [
        {
          ...block,
          rows: [
            {
              key: 'v1',
              cells: 'one',
              details: [
                {
                  label: '',
                  value: 'Open it ↗',
                  href: 'https://app.example.com/x',
                },
              ],
              actions: [],
            },
          ],
        },
      ],
    });
    panelElements(elements, withLink, { press: () => {}, edit: () => {} });
    const links = made.filter((item) => item.kind === 'Link');
    expect(links).toHaveLength(1);
    expect(links[0]?.props).toEqual({
      href: 'https://app.example.com/x',
      label: 'Open it ↗',
    });
  });
});

describe('the fields of an editor', () => {
  const fields: PanelNode = {
    type: 'Box',
    props: {},
    children: [
      {
        type: 'Input',
        props: { key: 'editor:users', label: 'Users', value: '5' },
        field: 'users',
      },
      {
        type: 'Select',
        props: { key: 'editor:type', label: 'Type', value: 'ramp' },
        options: [{ value: 'ramp', label: 'ramp' }],
        field: 'type',
      },
    ],
  };

  it("draws the surface's own Input and Select and gives what is typed or picked to the caller by field", () => {
    const { elements, made } = recorder();
    const edits: unknown[] = [];
    panelElements(elements, fields, {
      press: () => {},
      edit: (...args) => edits.push(args),
    });
    const input = made.find((item) => item.kind === 'Input');
    const select = made.find((item) => item.kind === 'Select');
    expect(input?.props).toMatchObject({
      key: 'editor:users',
      label: 'Users',
      value: '5',
    });
    expect(select?.props['options']).toEqual([{ value: 'ramp', label: 'ramp' }]);
    (input?.props['onInput'] as (value: string) => void)('7');
    (input?.props['onSubmit'] as (value: string) => void)('8');
    (select?.props['onSelect'] as (value: string) => void)('ramp');
    expect(edits).toEqual([
      ['users', '7'],
      ['users', '8'],
      ['type', 'ramp'],
    ]);
  });
});
