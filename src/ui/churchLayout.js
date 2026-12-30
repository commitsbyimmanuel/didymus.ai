// These coordinates and dimensions are all CSS pixels, independent of the map projection.
export function clusterPins(points, distance) {
  const groups = [];
  for (const point of points) {
    const members = [point];
    // A point can bridge two existing groups.
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups[i].some((p) => Math.hypot(p.x - point.x, p.y - point.y) < distance)) {
        members.push(...groups.splice(i, 1)[0]);
      }
    }
    groups.push(members);
  }
  return groups.map((members) => {
    members.sort((a, b) => a.index - b.index);
    return {
      members,
      x: members.reduce((sum, p) => sum + p.x, 0) / members.length,
      y: members.reduce((sum, p) => sum + p.y, 0) / members.length,
    };
  });
}

export const pinSpacing = (compact) => compact ? 38 : 26;
const NEIGHBOUR_ZOOM = 1.35;
const PREVIEW_ZOOM = 1.6;

// Keep the current scale within a tight group, but don't carry a close-up
// across the globe when the user picks a different destination.
export function selectionZoom(currentZoom, distanceAtUnitZoom, compact) {
  if (distanceAtUnitZoom * currentZoom < pinSpacing(compact)) return currentZoom;
  return Math.min(currentZoom, 1);
}

export function expansionZoom(pointsAtUnitZoom, compact, maxZoom, currentZoom) {
  // Show the second chat popup first. A further click separates the pins.
  if (!compact && currentZoom < NEIGHBOUR_ZOOM
    && pointsAtUnitZoom.filter((point) => point.chatEnabled).length >= 2) {
    return PREVIEW_ZOOM;
  }

  // Find the first scale at which the group splits, to within 0.01×.
  // Allow one pixel of clearance so small camera movements don't merge it again.
  const splits = (zoom) => clusterPins(pointsAtUnitZoom, (pinSpacing(compact) + 1) / zoom).length > 1;
  if (!splits(maxZoom)) return null;
  let low = currentZoom;
  let high = maxZoom;
  while (high - low > 0.01) {
    const middle = (low + high) / 2;
    if (splits(middle)) high = middle;
    else low = middle;
  }
  return high;
}

function intersects(a, b, gap) {
  return a.left < b.right + gap && a.right + gap > b.left
    && a.top < b.bottom + gap && a.bottom + gap > b.top;
}

function placeLabel(group, size, bounds, occupied) {
  const { x, y } = group;
  const { width, height } = size;
  if (width > bounds.right - bounds.left || height > bounds.bottom - bounds.top) return null;
  const offset = group.members.length > 1 ? 37 : 23;
  const centered = x - width / 2;
  const above = y - height - offset;
  const below = y + offset;
  const middle = y - height / 2;
  const candidates = [
    [centered, above], [centered, below],
    [x + offset, middle], [x - width - offset, middle],
    [x - width + 22, above], [x - width + 22, below],
    [x - 22, above], [x - 22, below],
    [centered, above - 22], [centered, below + 22],
    [x + offset + 48, middle], [x - width - offset - 48, middle],
  ];

  for (const [desiredLeft, desiredTop] of candidates) {
    const left = Math.max(bounds.left, Math.min(desiredLeft, bounds.right - width));
    const top = Math.max(bounds.top, Math.min(desiredTop, bounds.bottom - height));
    const box = { left, top, right: left + width, bottom: top + height };
    if (occupied.some((other) => intersects(box, other, 8))) continue;
    const endX = Math.max(left, Math.min(x, box.right));
    const endY = Math.max(top, Math.min(y, box.bottom));
    return { ...box, endX, endY };
  }
  return null;
}

export function layoutLabels(groups, sizes, bounds, activeIndex, compact, zoom) {
  const occupied = [];
  const candidates = [];
  const active = groups.flatMap((group) => group.members).find((p) => p.index === activeIndex);
  for (const group of groups) {
    const { x, y, members } = group;
    const r = members.length > 1 ? 17 : 11;
    occupied.push({ left: x - r, right: x + r, top: y - r, bottom: y + r });
    // The active popup always gets first choice of space.
    const featured = members.filter((p) => p.index === activeIndex || p.chatEnabled);
    for (const point of featured.length ? featured : [members[0]]) {
      const priority = point.index === activeIndex ? 2 : point.chatEnabled ? 1 : 0;
      const distance = active ? Math.hypot(point.x - active.x, point.y - active.y) : 0;
      candidates.push({ index: point.index, group, priority, distance });
    }
  }
  candidates.sort((a, b) => b.priority - a.priority || a.distance - b.distance);
  const labels = [];
  for (const { index, group } of candidates) {
    if (!sizes[index]) continue;
    if (labels.length) {
      const first = labels[0].group;
      if (Math.hypot(group.x - first.x, group.y - first.y) > pinSpacing(compact) * zoom) continue;
    }
    const box = placeLabel(group, sizes[index], bounds, occupied);
    if (!box) continue;
    labels.push({ index, group, ...box });
    occupied.push(box);
    if (compact || zoom < NEIGHBOUR_ZOOM || labels.length === 2) break;
  }
  return labels;
}
