import { useCallback, useEffect, useRef } from "react";
import { CHURCHES } from "../data/churches";
import ChurchMarkers from "./ChurchMarkers";
import { expansionZoom, selectionZoom } from "./churchLayout";

const toRadians = (degrees) => (degrees * Math.PI) / 180;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const MIN_ZOOM = 0.82;
const MAX_ZOOM = 7;

// Sample the same local land data at three densities. A small equirectangular
// mask avoids repeating a polygon search for each dot as the globe zooms.
function makeLandLayers(geojson) {
  const mask = document.createElement("canvas");
  const scale = 4;
  mask.width = 360 * scale;
  mask.height = 180 * scale;
  const ctx = mask.getContext("2d");
  ctx.setTransform(scale, 0, 0, -scale, 180 * scale, 90 * scale);
  for (const { geometry } of geojson.features) {
    ctx.beginPath();
    for (const ring of geometry.coordinates) {
      ctx.moveTo(...ring[0]);
      for (const [lng, lat] of ring) ctx.lineTo(lng, lat);
      ctx.closePath();
    }
    ctx.fill("evenodd");
  }
  const pixels = ctx.getImageData(0, 0, mask.width, mask.height).data;
  return [1, 2, 4].map((density) => {
    const points = [];
    const step = 1.45 / density;
    for (let row = 0; row * step <= 170; row++) {
      const lat = -85 + row * step;
      const spacing = step / Math.max(Math.cos(toRadians(lat)), 0.23);
      const y = Math.floor((90 - lat) * scale);
      for (let lng = -178 + (row % 2) * spacing / 2; lng < 178; lng += spacing) {
        const x = Math.floor((180 + lng) * scale);
        if (pixels[4 * (y * mask.width + x) + 3] >= 128) points.push(churchPoint({ lat, lng }));
      }
    }
    return points;
  });
}

function projector(yaw, pitch) {
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  return (point) => {
    const z = point.x * sinYaw + point.z * cosYaw;
    return {
      x: point.x * cosYaw - point.z * sinYaw,
      y: point.y * cosPitch - z * sinPitch,
      z: point.y * sinPitch + z * cosPitch,
    };
  };
}

function churchPoint(church) {
  const lat = toRadians(church.lat);
  const lng = toRadians(church.lng);
  return {
    x: Math.cos(lat) * Math.sin(lng),
    y: Math.sin(lat),
    z: Math.cos(lat) * Math.cos(lng),
  };
}

function shortestTarget(current, target) {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta;
}

export default function ChurchGlobe({ selection, onSelect }) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const markersRef = useRef(null);
  const resetRef = useRef(null);
  const dirty = useRef(true);
  const invalidate = useCallback(() => { dirty.current = true; }, []);
  const frameRef = useRef(null);
  const pointers = useRef(new Map());
  const activeRef = useRef(selection.index);
  const rotationRef = useRef({
    yaw: toRadians(55),
    pitch: toRadians(24),
    zoom: 1,
    targetZoom: 1,
    baseRadius: 1,
    velocityX: 0,
    velocityY: 0,
    targetYaw: null,
    targetPitch: null,
    lastInteraction: performance.now(),
  });

  useEffect(() => {
    dirty.current = true;
    const previous = churchPoint(CHURCHES[activeRef.current]);
    activeRef.current = selection.index;
    markersRef.current.dismiss();
    const rotation = rotationRef.current;
    const church = CHURCHES[selection.index];
    rotation.targetYaw = shortestTarget(rotation.yaw, toRadians(church.lng));
    rotation.targetPitch = toRadians(church.lat);
    const next = churchPoint(church);
    const distance = Math.hypot(next.x - previous.x, next.y - previous.y, next.z - previous.z);
    rotation.targetZoom = selection.zoom ?? selectionZoom(
      rotation.zoom, distance * rotation.baseRadius, stageRef.current.clientWidth <= 640,
    );
    rotation.velocityX = 0;
    rotation.velocityY = 0;
    rotation.lastInteraction = performance.now();
  }, [selection]);

  // A popup or cluster choice is already in view. Only the bottom list
  // needs to decide whether to back out of a previous close-up.
  function selectVisibleChurch(index) {
    onSelect(index, rotationRef.current.zoom);
  }

  function expandCluster(members) {
    const focus = members.find((p) => p.index === selection.index) ?? members[0];
    const { lat, lng } = CHURCHES[focus.index];
    const { baseRadius, zoom } = rotationRef.current;
    const project = projector(toRadians(lng), toRadians(lat));
    const points = members.map(({ index }) => {
      const { x, y } = project(churchPoint(CHURCHES[index]));
      return { index, x: x * baseRadius, y: y * baseRadius, chatEnabled: CHURCHES[index].chatEnabled };
    });
    const target = expansionZoom(points, stageRef.current.clientWidth <= 640, MAX_ZOOM, zoom);
    if (!target) return false;
    onSelect(focus.index, target);
    return true;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return undefined;

    const context = canvas.getContext("2d");
    const churchPoints = CHURCHES.map(churchPoint);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const abortController = new AbortController();
    let landLayers = [];
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let bounds;
    const header = stage.closest(".map-page").querySelector(".site-header");
    const hero = stage.closest(".map-hero").querySelector(".hero-copy");
    const meta = stage.parentElement.querySelector(".globe-meta");

    fetch("/ne_110m_land.geojson", { signal: abortController.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Map data request failed with ${response.status}`);
        return response.json();
      })
      .then((geojson) => {
        landLayers = makeLandLayers(geojson);
        dirty.current = true;
      })
      .catch((error) => {
        if (error.name !== "AbortError") console.error("Unable to load map data", error);
      });

    const resize = () => {
      dirty.current = true;
      const rect = stage.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const compact = width <= 640;
      rotationRef.current.baseRadius = Math.min(
        width * (compact ? 0.44 : 0.355), height * (compact ? 0.42 : 0.5),
      );
      bounds = {
        top: compact ? 6 : header.offsetHeight + 10,
        bottom: meta.getBoundingClientRect().top - rect.top - 6,
        left: compact ? 10 : hero.getBoundingClientRect().right - rect.left + 8,
        right: width - 10,
      };
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    observer.observe(header);
    observer.observe(hero);
    resize();

    let lastYaw, lastPitch, lastZoom;
    const render = (time) => {
      frameRef.current = requestAnimationFrame(render);
      const rotation = rotationRef.current;
      const zoomDistance = rotation.targetZoom - rotation.zoom;
      rotation.zoom += reduceMotion || Math.abs(zoomDistance) < 0.001 ? zoomDistance : zoomDistance * 0.14;
      if (rotation.targetYaw !== null) {
        const yawDistance = rotation.targetYaw - rotation.yaw;
        const pitchDistance = rotation.targetPitch - rotation.pitch;
        rotation.yaw += yawDistance * (reduceMotion ? 1 : 0.095);
        rotation.pitch += pitchDistance * (reduceMotion ? 1 : 0.095);
        if (Math.abs(yawDistance) < 0.001 && Math.abs(pitchDistance) < 0.001) {
          rotation.targetYaw = null;
          rotation.targetPitch = null;
        }
      } else if (!pointers.current.size) {
        rotation.yaw += rotation.velocityX;
        rotation.pitch = clamp(rotation.pitch + rotation.velocityY, -1.15, 1.15);
        rotation.velocityX *= 0.94;
        rotation.velocityY *= 0.9;
        if (!reduceMotion && rotation.zoom <= 1.01 && time - rotation.lastInteraction > 3500
          && !stage.matches(":focus-within") && !stage.querySelector(".church-markers :hover")) {
          rotation.yaw -= 0.00035;
        }
      }

      // A stationary zoomed view can keep its existing canvas and overlay.
      if (!dirty.current && lastYaw === rotation.yaw && lastPitch === rotation.pitch
        && lastZoom === rotation.zoom) return;
      dirty.current = false;
      lastYaw = rotation.yaw;
      lastPitch = rotation.pitch;
      lastZoom = rotation.zoom;
      resetRef.current.hidden = Math.abs(rotation.zoom - 1) < 0.04;
      context.clearRect(0, 0, width, height);
      const compact = width <= 640;
      const radius = rotation.baseRadius * rotation.zoom;
      const centerX = width * (compact ? 0.5 : 0.67);
      const centerY = height * (compact ? 0.5 : 0.46);
      const project = projector(rotation.yaw, rotation.pitch);

      const glow = context.createRadialGradient(centerX, centerY, radius * 0.55, centerX, centerY, radius * 1.18);
      glow.addColorStop(0, "rgba(255,255,255,0.015)");
      glow.addColorStop(0.82, "rgba(255,255,255,0.01)");
      glow.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = glow;
      context.beginPath();
      context.arc(centerX, centerY, radius * 1.18, 0, Math.PI * 2);
      context.fill();

      context.strokeStyle = "rgba(255,255,255,0.13)";
      context.lineWidth = 1;
      context.beginPath();
      context.arc(centerX, centerY, radius + 0.5, 0, Math.PI * 2);
      context.stroke();

      const detail = Math.min(rotation.zoom, radius / 340);
      const medium = clamp((detail - 1.6) / 0.6, 0, 1);
      const fine = clamp((detail - 3.3) / 0.9, 0, 1);
      const weights = [1 - medium, medium - fine, fine];
      context.fillStyle = "#fff";
      for (const [level, points] of landLayers.entries()) {
        const opacity = weights[level];
        if (!opacity) continue;
        for (const point of points) {
          const projected = project(point);
          if (projected.z <= -0.02) continue;
          const x = centerX + projected.x * radius;
          const y = centerY - projected.y * radius;
          if (x < -2 || x > width + 2 || y < -2 || y > height + 2) continue;
          const depth = clamp(projected.z, 0, 1);
          const fade = compact ? 1 : clamp((bounds.bottom - y) / 90, 0.08, 1);
          context.globalAlpha = opacity * (0.13 + depth * depth * 0.77) * fade;
          context.beginPath();
          context.arc(x, y, 0.7 + depth * 1.15, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.globalAlpha = 1;

      const points = churchPoints.map((point, index) => {
        const { x, y, z } = project(point);
        return {
          index, x: centerX + x * radius, y: centerY - y * radius, z,
          chatEnabled: CHURCHES[index].chatEnabled,
        };
      }).filter(({ x, y, z }) => z > 0.04 && x >= bounds.left && x <= bounds.right
        && y >= bounds.top && y <= bounds.bottom);

      const labels = markersRef.current.update(points, bounds, activeRef.current, compact, rotation.zoom);
      for (const { group, endX, endY, index } of labels) {
        context.beginPath();
        context.moveTo(group.x, group.y);
        context.lineTo(endX, endY);
        context.strokeStyle = index === activeRef.current ? "#d9ff42cc" : "#ffffff99";
        context.stroke();
      }

    };

    frameRef.current = requestAnimationFrame(render);
    return () => {
      abortController.abort();
      observer.disconnect();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const zoomBy = (factor) => {
    const rotation = rotationRef.current;
    rotation.targetZoom = clamp(rotation.targetZoom * factor, MIN_ZOOM, MAX_ZOOM);
    rotation.lastInteraction = performance.now();
  };

  // React's wheel listener is passive. Keep the browser from scrolling the
  // document while zooming the map, but leave browser zoom shortcuts intact.
  useEffect(() => {
    const stage = stageRef.current;
    const handleWheel = (event) => {
      if (event.ctrlKey || event.target.closest(".cluster-choices")) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      zoomBy(Math.exp(-event.deltaY * scale * 0.0018));
    };
    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => stage.removeEventListener("wheel", handleWheel);
  }, []);

  const handlePointerDown = (event) => {
    if (event.target.closest(".church-markers, .cluster-choices") || event.button !== 0) return;
    markersRef.current.dismiss();
    const rotation = rotationRef.current;
    rotation.targetYaw = null;
    rotation.targetPitch = null;
    rotation.velocityX = 0;
    rotation.velocityY = 0;
    rotation.lastInteraction = performance.now();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.classList.add("is-dragging");
  };

  const handlePointerMove = (event) => {
    const pointer = pointers.current.get(event.pointerId);
    if (!pointer) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    const rotation = rotationRef.current;
    if (pointers.current.size === 2) {
      const other = [...pointers.current.values()].find((point) => point !== pointer);
      const before = Math.hypot(pointer.x - other.x, pointer.y - other.y);
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (before > 0 && after > 0) zoomBy(after / before);
    } else if (pointers.current.size === 1) {
      const yaw = -dx * 0.006 / rotation.zoom;
      const pitch = dy * 0.005 / rotation.zoom;
      rotation.yaw += yaw;
      rotation.pitch = clamp(rotation.pitch + pitch, -1.15, 1.15);
      rotation.velocityX = yaw * 0.125;
      rotation.velocityY = pitch * 0.13;
    }
    rotation.lastInteraction = performance.now();
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  };

  const handlePointerUp = (event) => {
    pointers.current.delete(event.pointerId);
    rotationRef.current.lastInteraction = performance.now();
    if (!pointers.current.size) event.currentTarget.classList.remove("is-dragging");
  };

  const handleKeyDown = (event) => {
    if (event.target.closest(".cluster-choices") || event.ctrlKey || event.metaKey) return;
    const rotation = rotationRef.current;
    const step = (event.shiftKey ? 0.2 : 0.09) / rotation.zoom;
    if (event.key === "+" || event.key === "=") zoomBy(1.4);
    else if (event.key === "-") zoomBy(1 / 1.4);
    else if (event.key === "0" || event.key === "Escape") onSelect(selection.index, 1);
    else if (event.key === "ArrowLeft") rotation.yaw += step;
    else if (event.key === "ArrowRight") rotation.yaw -= step;
    else if (event.key === "ArrowUp") rotation.pitch = clamp(rotation.pitch - step, -1.15, 1.15);
    else if (event.key === "ArrowDown") rotation.pitch = clamp(rotation.pitch + step, -1.15, 1.15);
    else return;
    event.preventDefault();
    rotation.targetYaw = null;
    rotation.targetPitch = null;
    rotation.lastInteraction = performance.now();
  };

  return (
    <div className="globe-shell">
      <div
        className="globe-stage"
        ref={stageRef}
        role="application"
        aria-label="Church globe. Drag or use arrow keys to rotate. Scroll, pinch or use plus and minus to zoom. Press 0 to reset."
        tabIndex="0"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        <canvas ref={canvasRef} aria-hidden="true" />
        <ChurchMarkers ref={markersRef} onSelect={selectVisibleChurch} onExpand={expandCluster} invalidate={invalidate} />
        <div className="globe-crosshair globe-crosshair-x" aria-hidden="true" />
        <div className="globe-crosshair globe-crosshair-y" aria-hidden="true" />
      </div>

      <div className="globe-meta globe-meta-bottom">
        <span><b>DRAG</b> TO ROTATE</span>
        <button type="button" ref={resetRef} hidden onClick={() => onSelect(selection.index, 1)}>
          Reset zoom
        </button>
        <span><b>SCROLL</b> TO ZOOM</span>
        <span>{String(selection.index + 1).padStart(2, "0")} / {String(CHURCHES.length).padStart(2, "0")}</span>
      </div>
    </div>
  );
}
