/**
 * The tree of a card as the text it would be drawn as: a small flex layout (rows that share their
 * width between children, boxes of a fixed width, content pushed to the end of a box, a round
 * frame), so that a test and a drawing in a document read the alignment the card builds, without
 * the engine of Claude Code. A child that is wider than its room is NOT cut here: the line comes
 * out too wide and the test that looks for overflow sees it.
 *
 * A badge (reverse video) is drawn `⟦ text ⟧`: the brackets stand where the padding spaces are, so a
 * line keeps its width.
 */

import { visibleWidth } from '../../../mcp/src/render/primitives.js';
import type { ComponentNode } from './types.js';

const padEnd = (line: string, width: number): string =>
  line + ' '.repeat(Math.max(0, width - visibleWidth(line)));

const textOf = (node: ComponentNode & { type: 'Text' }): string => {
  const content = node.children.join('');
  if (node.props.inverse !== true) return content;
  const lead = content.startsWith(' ') ? '⟦' : '';
  const tail = content.length > 1 && content.endsWith(' ') ? '⟧' : '';
  return `${lead}${content.slice(lead === '' ? 0 : 1, tail === '' ? undefined : -1)}${tail}`;
};

const labelOf = (node: ComponentNode & { type: 'Button' }): string =>
  node.plain ? node.label : `[ ${node.label} ]`;

/** Columns a node needs on one line (its fixed width when it has one). */
export function measure(node: ComponentNode): number {
  switch (node.type) {
    case 'Text':
      return visibleWidth(textOf(node));
    case 'Button':
      return visibleWidth(labelOf(node));
    case 'Box': {
      if (node.props.width !== undefined) return node.props.width;
      const parts = node.children.map(measure);
      if (node.props.flexDirection === 'row') {
        return (
          parts.reduce((sum, part) => sum + part, 0) +
          (node.props.columnGap ?? 0) * Math.max(0, parts.length - 1)
        );
      }
      return Math.max(0, ...parts);
    }
  }
}

function drawRow(node: ComponentNode & { type: 'Box' }, avail: number): string[] {
  const gap = node.props.columnGap ?? 0;
  const widths = node.children.map(measure);
  const drawn = node.children.map((child) => draw(child, Number.POSITIVE_INFINITY));
  const total = widths.reduce((sum, part) => sum + part, 0) + gap * Math.max(0, widths.length - 1);
  const room = node.props.width ?? avail;
  const free = Number.isFinite(room) ? room - total : 0;
  const gaps = widths.slice(1).map(() => gap);
  let lead = 0;
  if (node.props.justifyContent === 'space-between' && widths.length >= 2 && free > 0) {
    const share = Math.floor(free / gaps.length);
    const rest = free - share * gaps.length;
    gaps.forEach((_, index) => {
      gaps[index] = gap + share + (index < rest ? 1 : 0);
    });
  } else if (node.props.justifyContent === 'flex-end' && free > 0) {
    lead = free;
  }
  const height = Math.max(1, ...drawn.map((lines) => lines.length));
  const lines: string[] = [];
  for (let index = 0; index < height; index += 1) {
    let line = ' '.repeat(lead);
    drawn.forEach((cell, at) => {
      line += padEnd(cell[index] ?? '', widths[at] ?? 0);
      if (at < gaps.length) line += ' '.repeat(gaps[at] ?? 0);
    });
    lines.push(node.props.width === undefined ? line.trimEnd() : padEnd(line, node.props.width));
  }
  return lines;
}

function drawColumn(node: ComponentNode & { type: 'Box' }, avail: number): string[] {
  const lines = node.children.flatMap((child) => draw(child, avail));
  const width = node.props.width;
  if (width === undefined) return lines;
  return lines.map((line) =>
    node.props.justifyContent === 'flex-end'
      ? ' '.repeat(Math.max(0, width - visibleWidth(line))) + line
      : padEnd(line, width),
  );
}

/** The lines of `node` at `avail` columns; a framed box is `avail` columns wide, frame included. */
export function draw(node: ComponentNode, avail: number): string[] {
  switch (node.type) {
    case 'Text':
      return [textOf(node)];
    case 'Button':
      return [labelOf(node)];
    case 'Box': {
      if (node.props.borderStyle !== undefined) {
        const left = node.props.paddingLeft ?? 0;
        const right = node.props.paddingRight ?? 0;
        const inner = avail - 2 - left - right;
        const { borderStyle: _frame, ...unframed } = node.props;
        const body = drawColumn({ ...node, props: unframed }, inner);
        return [
          `╭${'─'.repeat(avail - 2)}╮`,
          ...body.map((line) => `│${' '.repeat(left)}${padEnd(line, inner)}${' '.repeat(right)}│`),
          `╰${'─'.repeat(avail - 2)}╯`,
        ];
      }
      return node.props.flexDirection === 'row' ? drawRow(node, avail) : drawColumn(node, avail);
    }
  }
}

/** The card (or any tree) as text lines at `width` columns. */
export const layoutLines = (node: ComponentNode, width: number): string[] => draw(node, width);
