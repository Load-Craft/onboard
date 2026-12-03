// Lists in chat and the skill: a list is a numbered table in the conversation, the user answers by
// number or in words, and no text points at a card, a tab or a panel the plugin no longer has.
//
// Each rule ties a condition to an action in one sentence (regex over one sentence, no full stop
// inside), and every rule is checked by mutation: the sentence removed, and its sense reversed, must
// make the check fail.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PACK_ROOT } from "./helpers.ts";

const SKILL = join(PACK_ROOT, "skills", "loadcraft-test");

type Rule = [
  name: string,
  pattern: string,
  reversal: [before: string, after: string],
];

const RULES: Record<string, Rule[]> = {
  "references/conventions.md": [
    [
      "the numbers of the tool are copied, never renumbered",
      "with the numbers the tool printed\\. Copy the numbers and the names or handles exactly; never renumber",
      ["never renumber", "renumber freely"],
    ],
    [
      "the cut line is kept and the user is asked what to look for",
      "Keep the line that says the list was cut[^\\n]*?tell the user how many rows are not shown",
      ["Keep the line", "Drop the line"],
    ],
    [
      "a list whose tool takes query is read again with the word of the user",
      "is read again with the user's word as `query`",
      ["with the user's word as", "without the user's word as"],
    ],
    [
      "any other list is filtered from the rows at hand, not read again",
      "for any other list, filter the rows you have and do not call the tool again",
      ["do not call the tool again", "call the tool again"],
    ],
    [
      "a number maps to the name in the same table",
      "Map each number to the name or handle in the same table",
      ["in the same table", "from your memory of an earlier list"],
    ],
    [
      "a long choice is a table and a typed answer",
      "a longer choice is a table and a typed answer",
      ["a longer choice is a table", "a longer choice is a question"],
    ],
    [
      "an answer by number is never consent",
      "An answer by number is a choice only, never consent to a write or a cost",
      ["never consent", "consent"],
    ],
  ],
  "references/step-03-flows-docs.md": [
    [
      "the whole numbered list is shown in the conversation",
      "Show the numbered list in the conversation, every time",
      ["Show the numbered list", "Show only the first four"],
    ],
    [
      "the agent does not choose alone",
      "never choose journeys yourself without a choice from the user",
      ["never choose", "choose"],
    ],
    [
      "a number is mapped to the exact name of the table",
      "Map every number to the exact name in the table you just showed",
      ["the exact name in the table you just showed", "the name you remember"],
    ],
    [
      "unlisted proposals are not searched",
      "you cannot see them: say so, and take such a journey only by the exact name the user types",
      ["only by the exact name", "by any name you guess"],
    ],
    [
      "the question panel only for four or fewer",
      "only when the proposals are four or fewer",
      ["four or fewer", "more than four"],
    ],
  ],
  "SKILL.md": [
    [
      "the agent stops a test only on the word of the user",
      "call `process_cancel` only when the user asks to stop the test in words",
      ["only when the user asks", "whenever the numbers look bad, and"],
    ],
  ],
  "references/step-06-run.md": [
    [
      "the stop command of the mod is not followed by a second cancel",
      "so do not call `process_cancel` as well",
      ["do not call", "call"],
    ],
  ],
};

function text(name: string): string {
  return readFileSync(join(SKILL, name), "utf8");
}

describe("ChatListsSkillTestCase", () => {
  it("every rule holds and fails without its sentence or with its sense reversed", () => {
    for (const [name, rules] of Object.entries(RULES)) {
      const source = text(name);
      for (const [rule, patternSource, [before, after]] of rules) {
        const context = `${name}: ${rule}`;
        const pattern = new RegExp(patternSource);
        const match = pattern.exec(source);
        expect(match, `${context}: rule missing`).not.toBeNull();
        if (match === null) continue;
        const removed =
          source.slice(0, match.index) +
          source.slice(match.index + match[0].length);
        expect(
          pattern.test(removed),
          `${context}: removal does not fail the check`,
        ).toBe(false);
        const sentence = match[0];
        expect(sentence, `${context}: the reversal does not apply`).toContain(
          before,
        );
        const reversed =
          source.slice(0, match.index) +
          sentence.replace(before, () => after) +
          source.slice(match.index + sentence.length);
        expect(
          pattern.test(reversed),
          `${context}: reversal does not fail the check`,
        ).toBe(false);
      }
    }
  });

  it("no skill text points at the card, the tab or the panel of the mod", () => {
    const forbidden = [
      /loadcraft-panel/u,
      /Path tab/u,
      /card above the prompt/u,
      /LoadCraft panel/u,
    ];
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (entry.endsWith(".md")) files.push(path);
      }
    };
    const skills = join(PACK_ROOT, "skills");
    expect(existsSync(skills)).toBe(true);
    walk(skills);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const pattern of forbidden) {
        expect(pattern.test(content), `${file}: ${String(pattern)}`).toBe(
          false,
        );
      }
    }
  });
});
