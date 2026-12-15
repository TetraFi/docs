import assert from 'node:assert/strict';
import test from 'node:test';
import { overBudget, visibleLead } from './spec-budget.mjs';

const many = (n, word = 'word') => Array.from({ length: n }, () => word).join(' ');

// Catches a budget that counts the folded part again (which pushes writers to delete meaning to fit) and one that
// lets a long lead through because the whole text folds.
test('the budget counts the visible lead, not the folded toggle', () => {
  const folded = `Short lead here.\n\n<details><summary>What each value means</summary>\n\n${many(80)}.\n\n</details>`;
  assert.equal(visibleLead(folded), 'Short lead here.');
  // Long unfolded text the view would fold: only its lead shows.
  const unfolded = `The lead sentence says what it is. More ${many(40)}. Another sentence with ${many(20)}.`;
  assert.equal(visibleLead(unfolded), 'The lead sentence says what it is.');
  const spec = { components: { schemas: {
    Fine: { description: folded },
    Folds: { description: unfolded },
    LongLead: { description: `${many(35)}.\n\n<details><summary>Rules</summary>\n\nMore.\n\n</details>` },
  } } };
  assert.deepEqual(overBudget(spec).map((f) => [f.pointer, f.words]), [['#/components/schemas/LongLead/description', 35]]);
});
