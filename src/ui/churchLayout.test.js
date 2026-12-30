import assert from "node:assert/strict";
import { test } from "node:test";
import { clusterPins, expansionZoom, layoutLabels, pinSpacing, selectionZoom } from "./churchLayout.js";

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

test("the first click previews nearby churches, then zooms only enough to separate RAK", () => {
  assert.equal(clusterPins(uae, pinSpacing(false)).length, 1);
  const preview = expansionZoom(uae, false, 7, 1);
  assert.equal(preview, 1.6);
  const zoom = expansionZoom(uae, false, 7, preview);
  assert.ok(zoom > 5 && zoom < 5.3);
  const expanded = uae.map((p) => ({ ...p, x: p.x * zoom, y: p.y * zoom }));
  const groups = clusterPins(expanded, pinSpacing(false));
  assert.deepEqual(groups.map((g) => g.members.map((p) => p.index)), [[0], [1, 2, 3]]);
  assert.equal(expansionZoom(uae.slice(1), false, 7, zoom), null);
  assert.equal(expansionZoom(uae, true, 7, 1), null);
});

test("ordinary selections don't force a zoom or carry a close-up to a different region", () => {
  assert.equal(selectionZoom(0.82, 100, false), 0.82);
  assert.equal(selectionZoom(1, 5, false), 1);
  assert.equal(selectionZoom(1.6, 5, false), 1.6);
  assert.equal(selectionZoom(6, 0.4, false), 6);
  assert.equal(selectionZoom(7, 250, false), 1);
});

test("the overview shows just the selected popup and zooming reveals only neighbours", () => {
  const points = [...uae, { index: 4, x: 1190, y: 300 }];
  const allSizes = [...sizes, { width: 230, height: 84 }];
  const groups = clusterPins(points, pinSpacing(false));
  const visible = (zoom, selected) =>
    layoutLabels(groups, allSizes, desktop, selected, false, zoom).map((label) => label.index);
  assert.deepEqual(visible(0.82, 0), [0]);
  assert.deepEqual(visible(1, 0), [0]);
  assert.deepEqual(visible(1, 1), [1]);
  assert.deepEqual(visible(1.34, 0), [0]);
  assert.deepEqual(visible(1.4, 0), [0, 1]);
  assert.deepEqual(visible(1.6, 4), [4]);
  assert.deepEqual(visible(1.6, 2), [2, 1]);
  assert.deepEqual(visible(1, 0), [0]);
});

test("two clickable popups fit above and below a shared marker with distinct connector ends", () => {
  const groups = clusterPins(uae, pinSpacing(false));
  const [above, below] = layoutLabels(groups, sizes, desktop, 0, false, 1.6);
  assert.equal(above.index, 0);
  assert.equal(below.index, 1);
  assert.ok(above.bottom < groups[0].y && below.top > groups[0].y);
  assert.equal(above.endY, above.bottom);
  assert.equal(below.endY, below.top);
  assert.equal(above.endX, groups[0].x);
});

test("choosing a Dubai church after the split keeps its nearest chat neighbour visible", () => {
  const closeUp = uae.map((p) => ({
    ...p,
    x: 925 + (p.x - uae[2].x) * 5.2,
    y: 344 + (p.y - uae[2].y) * 5.2,
  }));
  const groups = clusterPins(closeUp, pinSpacing(false));
  assert.equal(groups.length, 2);
  const cards = layoutLabels(groups, sizes, desktop, 2, false, 5.2);
  assert.deepEqual(cards.map((card) => card.index), [2, 1]);
});

test("cards avoid other markers, neighbouring cards and the edges of the map", () => {
  const groups = clusterPins([
    { index: 0, x: 640, y: 110 },
    { index: 1, x: 680, y: 225 },
    { index: 2, x: 1350, y: 530 },
  ], 26);
  const cards = layoutLabels(groups, sizes, desktop, 0, false, 5);
  assert.equal(cards.length, 2);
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
    const labels = layoutLabels(groups, smallSizes, phone, index, true, 7);
    assert.deepEqual(labels.map((label) => label.index), [index]);
  }
});
