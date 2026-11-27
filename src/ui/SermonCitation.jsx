import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

function dateLabel(value, format) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return new Intl.DateTimeFormat("en-GB", { ...format, timeZone: "UTC" }).format(date);
}

export default function SermonCitation({ source }) {
  const panelId = useId();
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const timerRef = useRef(null);
  const pinnedRef = useRef(false);
  const closingRef = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const fullDate = dateLabel(source.date, { day: "numeric", month: "long", year: "numeric" });
  const shortDate = dateLabel(source.date, { month: "short", year: "numeric" });

  const hide = () => {
    clearTimeout(timerRef.current);
    // Return keyboard focus without reopening the hover/focus preview.
    closingRef.current = true;
    if (panelRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
    panelRef.current?.hidePopover();
    pinnedRef.current = false;
    closingRef.current = false;
  };

  const show = () => {
    if (closingRef.current) return;
    clearTimeout(timerRef.current);
    const panel = panelRef.current;
    const button = buttonRef.current;
    if (!panel || !button) return;
    panel.showPopover();
    const anchor = button.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const below = anchor.bottom + 10;
    const top = below + box.height <= window.innerHeight - 12 ? below : anchor.top - box.height - 10;
    panel.style.left = `${Math.max(12, Math.min(anchor.left, window.innerWidth - box.width - 12))}px`;
    panel.style.top = `${Math.max(12, Math.min(top, window.innerHeight - box.height - 12))}px`;
  };

  const scheduleHide = () => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (!pinnedRef.current && !panelRef.current?.contains(document.activeElement)) hide();
    }, 180);
  };

  const handleEscape = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      hide();
    }
  };

  useEffect(() => {
    const closeOnScroll = (event) => {
      if (!panelRef.current?.contains(event.target)) hide();
    };
    window.addEventListener("resize", hide);
    document.addEventListener("scroll", closeOnScroll, { capture: true, passive: true });
    return () => {
      clearTimeout(timerRef.current);
      window.removeEventListener("resize", hide);
      document.removeEventListener("scroll", closeOnScroll, true);
    };
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        className="sermon-citation"
        type="button"
        aria-label={`Source: ${source.title}, ${fullDate}`}
        aria-controls={panelId}
        aria-expanded={expanded}
        aria-haspopup="dialog"
        onPointerEnter={(event) => { if (event.pointerType !== "touch") show(); }}
        onPointerLeave={scheduleHide}
        onFocus={show}
        onBlur={scheduleHide}
        onKeyDown={handleEscape}
        onClick={() => {
          if (pinnedRef.current && panelRef.current.matches(":popover-open")) hide();
          else {
            show();
            pinnedRef.current = true;
          }
        }}
      >
        {shortDate}
      </button>
      {createPortal(
        <aside
          ref={panelRef}
          id={panelId}
          className="sermon-source"
          popover="auto"
          role="dialog"
          aria-label="Sermon source"
          onToggle={(event) => {
            const open = event.newState === "open";
            setExpanded(open);
            if (!open) pinnedRef.current = false;
          }}
          onPointerEnter={() => clearTimeout(timerRef.current)}
          onPointerLeave={scheduleHide}
          onFocus={() => clearTimeout(timerRef.current)}
          onBlur={scheduleHide}
          onKeyDown={handleEscape}
        >
          <button className="source-close" type="button" aria-label="Close sermon source" onClick={hide}>×</button>
          <h2>{source.title}</h2>
          <p className="source-preacher">{source.preacher}</p>
          <p className="source-date">{fullDate}</p>
          <blockquote>{source.text}</blockquote>
        </aside>,
        document.body,
      )}
    </>
  );
}
