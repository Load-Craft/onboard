/**
 * The panel as plain data: `Box` and `Text` like every drawing of the mod, plus what a panel has and the
 * band has not: a `Button` (a group, a row, an action) and a `Progress` (a section being read). A button carries the action it stands for as data; `elements.ts` turns the tree into the
 * elements `$.ui.resolve(e)` hands a `ui.render` hook, and the press is answered by the hooks module.
 * Pure: no `$`, no clock.
 */

import type { Group, Section } from './place.js';

export type Props = Readonly<Record<string, string | number | boolean>>;

/** An address drawn inside a `Text` as a `Link` (plain text where the surface cannot link); the caller passes a safe address only. */
export interface PanelLink {
  readonly type: 'Link';
  readonly href: string;
  readonly label: string;
}

export interface PanelText {
  readonly type: 'Text';
  readonly props: Props;
  readonly children: readonly (string | PanelText | PanelLink)[];
}

export interface PanelBox {
  readonly type: 'Box';
  readonly props: Props;
  readonly children: readonly PanelNode[];
}

/** The actions of a section that put a fixed phrase in the prompt; the phrase is worked out when the key is pressed. */
export type ActName =
  | 'checkEnv'
  | 'importDocs'
  | 'flowAction'
  | 'scenarioAction'
  | 'datasetAction'
  | 'profileRun'
  | 'profileDefault'
  | 'profileNew'
  | 'profileEdit'
  | 'savedRun'
  | 'savedSchedule'
  | 'runRerun'
  | 'runBaseline'
  | 'runCompare'
  | 'runStop';

/** What a press does. The hooks module decides how; nothing here sends, writes or calls. */
export type PanelAction =
  | { readonly do: 'group'; readonly group: Group }
  | { readonly do: 'refresh' }
  | { readonly do: 'close' }
  | { readonly do: 'full' }
  | { readonly do: 'hint'; readonly phrase: string }
  | { readonly do: 'act'; readonly act: ActName }
  /** The two buttons of the profile editor: the save puts a phrase in the prompt, the cancel drops what was typed. */
  | { readonly do: 'editor'; readonly op: 'save' | 'discard' }
  /** A row of a section: the first press makes it the current item, a press on the current one opens or closes its details. */
  | { readonly do: 'open'; readonly section: Section; readonly item: string };

export interface ButtonProps {
  /** The address of the button: the ring finds it again by it after a redraw. */
  readonly key: string;
  readonly label?: string;
  /** One digit or lowercase letter that presses it while the panel holds the keys. */
  readonly hotkey?: string;
  /** Drawn without chrome: `o: refresh`, or the label alone when there is no hotkey. */
  readonly plain?: true;
  readonly dimColor?: true;
  readonly autoFocus?: true;
}

export interface PanelButton {
  readonly type: 'Button';
  readonly props: ButtonProps;
  /** `Text`s drawn in place of the label (an inverse chip); the label then names the control. */
  readonly children: readonly PanelText[];
  readonly action: PanelAction;
}

export interface PanelProgress {
  readonly type: 'Progress';
  /** What is being done; no value: it is running with no known end. */
  readonly props: { readonly label: string };
}

/** A text field: the surface's own `Input`; each change is given to the caller as the field's name and the text. */
export interface PanelInput {
  readonly type: 'Input';
  readonly props: Props;
  readonly field: string;
}

/** A pick of one of several: the surface's own `Select`; a pick is given to the caller as the field's name and the value. */
export interface PanelSelect {
  readonly type: 'Select';
  readonly props: Props;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
  }[];
  readonly field: string;
}

export type PanelNode =
  PanelText | PanelBox | PanelButton | PanelProgress | PanelInput | PanelSelect;

export const text = (content: string, props: Props = {}): PanelText => ({
  type: 'Text',
  props,
  children: [content],
});

export const link = (href: string, label: string): PanelLink => ({
  type: 'Link',
  href,
  label,
});

export const box = (props: Props, children: readonly PanelNode[]): PanelBox => ({
  type: 'Box',
  props,
  children,
});

export function button(
  props: ButtonProps,
  action: PanelAction,
  children: readonly PanelText[] = [],
): PanelButton {
  return { type: 'Button', props, children, action };
}

function textOfText(node: PanelText): string {
  return node.children
    .map((child) =>
      typeof child === 'string' ? child : child.type === 'Link' ? child.label : textOfText(child),
    )
    .join('');
}

const size = (value: string): number => [...value].length;

/**
 * What a button draws on the terminal: `[ label ]`; without chrome (`plain`) `hotkey: label`, or the
 * label alone when it has no hotkey. The children take the label's place.
 */
function drawnButton(node: PanelButton): string {
  const label =
    node.children.length > 0 ? node.children.map(textOfText).join('') : (node.props.label ?? '');
  if (node.props.plain !== true) return `[ ${label} ]`;
  return node.props.hotkey === undefined ? label : `${node.props.hotkey}: ${label}`;
}

/** What an Input or a Select draws on the terminal: `label: value`, the choice with a mark that it opens. */
function drawnField(node: PanelInput | PanelSelect): string {
  const label = String(node.props['label'] ?? '');
  if (node.type === 'Input') {
    const value = String(node.props['value'] ?? '');
    return `${label}: ${value === '' ? String(node.props['placeholder'] ?? '') : value}`;
  }
  const chosen = node.options.find((option) => option.value === node.props['value']);
  return `${label}: ${chosen?.label ?? String(node.props['value'] ?? '')} ▾`;
}

const gapOf = (node: PanelBox): number =>
  typeof node.props['columnGap'] === 'number' ? node.props['columnGap'] : 0;

const isHidden = (node: PanelBox): boolean => node.props['display'] === 'none';

/** The text of a node as a terminal would show it, one line per row of a column; a hidden Box shows nothing. */
export function textOfPanel(node: PanelNode): string {
  switch (node.type) {
    case 'Text':
      return textOfText(node);
    case 'Button':
      return drawnButton(node);
    case 'Progress':
      return node.props.label;
    case 'Input':
    case 'Select':
      return drawnField(node);
    case 'Box': {
      if (isHidden(node)) return '';
      const parts = node.children.map(textOfPanel);
      if (node.props['flexDirection'] !== 'row') return parts.join('\n');
      const joiner =
        node.props['justifyContent'] === 'space-between' ? ' ' : ' '.repeat(gapOf(node));
      return parts.filter((part) => part !== '').join(joiner);
    }
  }
}

/** The rows of a panel tree as text: one line for each child of the root. */
export function drawnLines(root: PanelBox): string[] {
  return root.children.map(textOfPanel);
}

/**
 * The least columns a node needs: a text that the surface cuts at its edge (`wrap: truncate-*`) needs
 * one, the others their whole text, a row the sum of its children and gaps (a row that wraps, the widest
 * of them), a hidden Box none. A Box with a border and padding adds what they take.
 */
export function minWidth(node: PanelNode): number {
  switch (node.type) {
    case 'Text': {
      const wrap = node.props['wrap'];
      return typeof wrap === 'string' && wrap.startsWith('truncate') ? 1 : size(textOfText(node));
    }
    case 'Button':
      return size(drawnButton(node));
    case 'Progress':
      return size(node.props.label);
    case 'Input':
    case 'Select':
      return size(drawnField(node));
    case 'Box': {
      if (isHidden(node)) return 0;
      const widths = node.children.map(minWidth);
      const frame =
        (node.props['borderStyle'] === undefined ? 0 : 2) +
        2 * (typeof node.props['paddingX'] === 'number' ? node.props['paddingX'] : 0) +
        (typeof node.props['paddingLeft'] === 'number' ? node.props['paddingLeft'] : 0);
      if (node.props['flexDirection'] === 'row' && node.props['flexWrap'] !== 'wrap') {
        const gaps = Math.max(0, widths.length - 1) * gapOf(node);
        return widths.reduce((sum, width) => sum + width, 0) + gaps + frame;
      }
      return Math.max(0, ...widths) + frame;
    }
  }
}

/** Every button of the tree, in drawing order (the hidden ones too: their hotkeys are live). */
export function buttonsOf(node: PanelNode): PanelButton[] {
  if (node.type === 'Button') return [node];
  if (node.type === 'Box') return node.children.flatMap(buttonsOf);
  return [];
}

/** The hotkeys the tree draws, in drawing order. */
export function hotkeysOf(node: PanelNode): string[] {
  return buttonsOf(node).flatMap((item) =>
    item.props.hotkey === undefined ? [] : [item.props.hotkey],
  );
}
