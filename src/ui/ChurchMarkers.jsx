import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { CHURCHES } from "../data/churches";
import ChurchChatLink from "./ChurchChatLink";
import { clusterPins, layoutLabels, pinSpacing } from "./churchLayout";

function ChurchPopup({ church, onSelect, labelRef }) {
  return (
    <div className="pin-label" ref={labelRef}>
      <button type="button" className="pin-select" onClick={onSelect}>
        <span className="pin-label-icon" aria-hidden="true">✦</span>
        <span className="pin-details">
          <strong>{church.shortName}</strong>
          <small>{church.city}, {church.countryCode}</small>
        </span>
      </button>
      <ChurchChatLink church={church} />
      <div className="pin-notes">
        <p>Metrics will appear here in the future</p>
        {church.chatEnabled && (
          <p>Click the chat icon above to chat with didymus about this church.</p>
        )}
      </div>
    </div>
  );
}

export default function ChurchMarkers({ ref, onSelect, onExpand, invalidate }) {
  const pins = useRef([]);
  const labels = useRef([]);
  const sizes = useRef([]);
  const groups = useRef([]);
  const [choices, setChoices] = useState(null);

  useEffect(invalidate, [choices, invalidate]);

  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const index = labels.current.indexOf(target);
        sizes.current[index] = { width: target.offsetWidth, height: target.offsetHeight };
      }
      invalidate();
    });
    for (const label of labels.current) observer.observe(label);
    return () => observer.disconnect();
  }, [invalidate]);

  // The map supplies screen coordinates. Moving the pins doesn't require a
  // React render for every frame of globe rotation.
  useImperativeHandle(ref, () => ({
    dismiss() {
      setChoices(null);
    },
    update(points, bounds, activeIndex, compact, zoom) {
      if (choices) return [];
      const clusters = clusterPins(points, pinSpacing(compact));
      const placed = layoutLabels(clusters, sizes.current, bounds, activeIndex, compact, zoom);
      groups.current = [];
      for (const group of clusters) groups.current[group.members[0].index] = group;

      for (const [index, pin] of pins.current.entries()) {
        const group = groups.current[index];
        if (pin.hidden !== !group) pin.hidden = !group;
        if (!group) continue;
        const count = group.members.length;
        const active = group.members.some((p) => p.index === activeIndex);
        pin.style.transform = `translate(${group.x}px, ${group.y}px) translate(-50%, -50%)`;
        pin.classList.toggle("is-active", active);
        pin.classList.toggle("is-cluster", count > 1);
        if (pin.dataset.count !== String(count)) {
          pin.dataset.count = String(count);
          pin.setAttribute("aria-label", count > 1
            ? `Explore ${count} nearby churches` : `View ${CHURCHES[index].name}`);
        }
      }

      for (const [index, label] of labels.current.entries()) {
        const box = placed.find((item) => item.index === index);
        label.classList.toggle("is-shown", Boolean(box));
        label.classList.toggle("is-active", index === activeIndex);
        if (box) {
          label.style.left = `${box.left}px`;
          label.style.top = `${box.top}px`;
        }
      }
      return placed;
    },
  }));

  function activatePin(index) {
    const group = groups.current[index];
    if (!group) return;
    if (group.members.length === 1) onSelect(index);
    else if (!onExpand(group.members)) setChoices(group.members.map((point) => point.index));
  }

  function closeChoices() {
    setChoices(null);
    requestAnimationFrame(() => pins.current[choices[0]]?.focus({ preventScroll: true }));
  }

  return (
    <>
      <div className="church-markers" inert={Boolean(choices)}>
        {CHURCHES.map((church, index) => (
          <button
            key={church.id}
            ref={(node) => { pins.current[index] = node; }}
            type="button"
            className="pin-marker"
            onClick={() => activatePin(index)}
            hidden
          >
            <span className="pin-pulse" />
            <span className="pin-core" />
          </button>
        ))}
        {CHURCHES.map((church, index) => (
          <ChurchPopup
            key={church.id}
            church={church}
            onSelect={() => onSelect(index)}
            labelRef={(node) => { labels.current[index] = node; }}
          />
        ))}
      </div>
      {choices && (
        <div
          className="cluster-choices"
          role="group"
          aria-label="Nearby churches"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeChoices();
          }}
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setChoices(null);
          }}
        >
          <div className="cluster-heading">
            <strong>{choices.length} churches</strong>
            <button type="button" aria-label="Close" onClick={closeChoices}>×</button>
          </div>
          {choices.map((index, position) => (
            <button
              type="button"
              key={CHURCHES[index].id}
              autoFocus={position === 0}
              onClick={() => {
                setChoices(null);
                onSelect(index);
              }}
            >
              {CHURCHES[index].shortName}
              <span aria-hidden="true">↗</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
