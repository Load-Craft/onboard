// The text filter of the chat lists: case and accents are ignored, the way a person types a name.

import { describe, expect, it } from 'vitest';

import { foldText, matchesQuery } from '../../src/tools/listQuery.js';

describe('foldText', () => {
  it('lowercases and drops accents, including the Polish letters that do not decompose', () => {
    expect(foldText('Zażółć GĘŚLĄ jaźń')).toBe('zazolc gesla jazn');
    expect(foldText('Łódź')).toBe('lodz');
    expect(foldText('Crème Brûlée')).toBe('creme brulee');
  });

  it('keeps digits, punctuation and the order of the text', () => {
    expect(foldText('Check-out v2 /cart')).toBe('check-out v2 /cart');
  });

  it('treats a composed and a decomposed letter alike', () => {
    expect(foldText('é')).toBe(foldText('é'));
  });
});

describe('matchesQuery', () => {
  it('matches a part of any of the texts, ignoring case and accents', () => {
    expect(matchesQuery('KOSZULA', ['Szukaj koszuli', 'x'])).toBe(false);
    expect(matchesQuery('szukaj', ['Szukaj koszuli'])).toBe(true);
    expect(matchesQuery('zolc', ['Zażółć'])).toBe(true);
    expect(matchesQuery('cart', ['Log in', 'Add to CART'])).toBe(true);
  });

  it('does not match when no text holds the query', () => {
    expect(matchesQuery('refund', ['Log in', 'Check out'])).toBe(false);
  });

  it('ignores the spaces around the query and treats several words as one phrase', () => {
    expect(matchesQuery('  add to  ', ['Add to cart'])).toBe(true);
    expect(matchesQuery('add cart', ['Add to cart'])).toBe(false);
  });
});
