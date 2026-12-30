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

// Project the group at the destination before zooming. If even the closest
// view can't separate the members, offer a chooser instead of a dead zoom.
export function expansionZoom(pointsAtUnitZoom, compact, maxZoom) {
  for (let zoom = 2; zoom <= maxZoom; zoom++) {
    if (clusterPins(pointsAtUnitZoom, (pinSpacing(compact) + 2) / zoom).length > 1) return zoom;
  }
  return null;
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

export function layoutLabels(groups, sizes, bounds, activeIndex, compact) {
  const occupied = [];
  const candidates = [];
  for (const group of groups) {
    const { x, y, members } = group;
    const r = members.length > 1 ? 17 : 11;
    occupied.push({ left: x - r, right: x + r, top: y - r, bottom: y + r });
    // Keep a selected church and chat-enabled neighbours individually accessible.
    const featured = members.filter((p) => p.index === activeIndex || p.chatEnabled);
    for (const point of featured.length ? featured : [members[0]]) {
      const priority = point.index === activeIndex ? 2 : point.chatEnabled ? 1 : 0;
      candidates.push({ index: point.index, group, priority });
    }
  }
  candidates.sort((a, b) => b.priority - a.priority);
  const labels = [];
  for (const { index, group } of candidates) {
    if (!sizes[index]) continue;
    const box = placeLabel(group, sizes[index], bounds, occupied);
    if (!box) continue;
    labels.push({ index, group, ...box });
    occupied.push(box);
    if (labels.length === (compact ? 1 : 4)) break;
  }
  return labels;
}
