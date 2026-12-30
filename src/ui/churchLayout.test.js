import assert from "node:assert/strict";
import { test } from "node:test";
import { clusterPins, expansionZoom, layoutLabels, pinSpacing } from "./churchLayout.js";

// Approximate projected locations of the four UAE churches in the initial desktop view.
const uae = [
  { index: 0, x: 925, y: 344, chatEnabled: true },
  { index: 1, x: 921.3, y: 347.6, chatEnabled: true },
  { index: 2, x: 921.0, y: 347.8 },
  { index: 3, x: 921.1, y: 348.1 },
];
const desktop = { left: 620, right: 1370, top: 92, bottom: 545 };
const sizes = uae.map((p) => ({ width: 230, height: p.chatEnabled ? 118 : 84 }));

test("a bridge joins both neighbours regardless of input order", () => {
  const points = [{ index: 0, x: 0, y: 10 }, { index: 1, x: 38, y: 10 }, { index: 2, x: 19, y: 10 }];
  for (const order of [points, [...points].reverse()]) {
    assert.deepEqual(clusterPins(order, 20), [{ members: points, x: 19, y: 10 }]);
  }
});

test("zoom separates RAK and Dubai, then the remaining group needs a chooser", () => {
  assert.equal(clusterPins(uae, pinSpacing(false)).length, 1);
  const zoom = expansionZoom(uae, false, 7);
  assert.ok(zoom > 1 && zoom <= 7);
  const expanded = uae.map((p) => ({ ...p, x: p.x * zoom, y: p.y * zoom }));
  const groups = clusterPins(expanded, pinSpacing(false));
  assert.deepEqual(groups.map((g) => g.members.map((p) => p.index)), [[0], [1, 2, 3]]);
  assert.equal(expansionZoom(uae.slice(1), false, 7), null);
  assert.equal(expansionZoom(uae, true, 7), null);
});

test("two clickable popups fit above and below a shared marker with distinct connector ends", () => {
  const groups = clusterPins(uae, pinSpacing(false));
  const [above, below] = layoutLabels(groups, sizes, desktop, 0, false);
  assert.equal(above.index, 0);
  assert.equal(below.index, 1);
  assert.ok(above.bottom < groups[0].y && below.top > groups[0].y);
  assert.equal(above.endY, above.bottom);
  assert.equal(below.endY, below.top);
  assert.equal(above.endX, groups[0].x);
});

test("cards avoid other markers, neighbouring cards and the edges of the map", () => {
  const groups = clusterPins([
    { index: 0, x: 640, y: 110 },
    { index: 1, x: 680, y: 225 },
    { index: 2, x: 1350, y: 530 },
  ], 26);
  const cards = layoutLabels(groups, sizes, desktop, 0, false);
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.ok(card.top >= desktop.top && card.bottom <= desktop.bottom);
    assert.ok(card.left >= desktop.left && card.right <= desktop.right);
    for (const marker of groups) {
      assert.ok(marker.x < card.left || marker.x > card.right || marker.y < card.top || marker.y > card.bottom);
    }
    for (const other of cards) {
      if (card === other) continue;
      assert.ok(card.right < other.left || card.left > other.right
        || card.bottom < other.top || card.top > other.bottom);
    }
  }
});

test("even a 320px phone gives each selected church the single popup slot", () => {
  const groups = clusterPins(uae.map((p) => ({ ...p, x: 160, y: 150 })), pinSpacing(true));
  const phone = { top: 6, bottom: 276, left: 10, right: 310 };
  const smallSizes = uae.map(() => ({ width: 254, height: 110 }));
  for (const { index } of uae) {
    const labels = layoutLabels(groups, smallSizes, phone, index, true);
    assert.deepEqual(labels.map((label) => label.index), [index]);
  }
});
