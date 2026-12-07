import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";

export default function AccountMenu({ email, onLogout, isSigningOut }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div className="account-menu" ref={root} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (open && event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      <button type="button" className="account-avatar" ref={trigger} aria-label="Tài khoản"
        aria-expanded={open} aria-controls={open ? "account-panel" : undefined}
        onClick={() => setOpen(!open)}>
        {(email || "M")[0].toUpperCase()}
      </button>
      {open && (
        <div className="account-panel" id="account-panel">
          <div className="account-heading">
            <strong>Tài khoản</strong>
            {email && <span>{email}</span>}
          </div>
          <button type="button" onClick={onLogout} disabled={isSigningOut}>
            <Icon name="logout" size={17} />
            {isSigningOut ? "Đang đăng xuất…" : "Đăng xuất"}
          </button>
        </div>
      )}
    </div>
  );
}
