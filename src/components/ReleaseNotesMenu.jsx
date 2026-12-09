import { useEffect, useId, useRef, useState } from "react";
import { releaseNotes } from "../content/releaseNotes";
import { formatReportDay } from "../utils/statistics";
import Icon from "./Icon";

function hasSeenRelease(key) {
  try {
    return window.localStorage.getItem(key) === "seen";
  } catch {
    return false;
  }
}

export default function ReleaseNotesMenu({ userId, onOpenFeature }) {
  const latestRelease = releaseNotes[0];
  const storageKey = `moneyflow:release-seen:${userId}:${latestRelease.id}`;
  const [seen, setSeen] = useState(() => hasSeenRelease(storageKey));
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const closeButton = useRef(null);
  const trigger = useRef(null);
  const panelId = useId();
  const titleId = useId();

  useEffect(() => {
    function syncReadStatus(event) {
      if (event.key === storageKey || event.key === null) setSeen(hasSeenRelease(storageKey));
    }
    window.addEventListener("storage", syncReadStatus);
    return () => window.removeEventListener("storage", syncReadStatus);
  }, [storageKey]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    function closeOutside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function togglePanel() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setSeen(true);
    try {
      window.localStorage.setItem(storageKey, "seen");
    } catch {
      // The panel still works when this browser restricts storage.
    }
  }

  function closePanel() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="release-menu" ref={root} onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (open && event.key === "Escape") {
        event.stopPropagation();
        closePanel();
      }
    }}>
      <button type="button" className="release-trigger" ref={trigger}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={seen ? "Có gì mới" : "Có gì mới, có cập nhật chưa xem"}
        onClick={togglePanel}>
        <Icon name="bell" size={18} />
        <span className="release-trigger-label">Có gì mới</span>
        {!seen && <span className="release-unread-dot" aria-hidden="true" />}
      </button>

      {open && (
        <section className="release-panel" id={panelId} aria-labelledby={titleId}>
          <div className="release-panel-heading">
            <h2 id={titleId}>Có gì mới</h2>
            <button type="button" className="close-button" ref={closeButton}
              aria-label="Đóng mục Có gì mới" onClick={closePanel}>×</button>
          </div>
          <div className="release-list" tabIndex={0} role="group" aria-label="Lịch sử cập nhật">
            {releaseNotes.map((release) => (
              <article key={release.id} className="release-entry">
                <time dateTime={release.date}>{formatReportDay(release.date, true)}</time>
                <h3>{release.title}</h3>
                <ul>
                  {release.items.map((item) => (
                    <li key={item.title}>
                      <span className="release-category">{item.category}</span>
                      <h4>{item.title}</h4>
                      <p>{item.description}</p>
                      {item.action && (
                        <button type="button" className="journal-link" onClick={() => {
                          setOpen(false);
                          onOpenFeature(item.action.target);
                        }}>{item.action.label} <span aria-hidden="true">→</span></button>
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
