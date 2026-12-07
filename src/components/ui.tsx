import { ReactNode, useEffect, useRef, useState } from "react";
import { formatNumeric, parseNumeric, parseTime } from "../domain/dates";

export function Modal(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${props.wide ? "modal-wide" : ""}`} role="dialog" aria-label={props.title}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

export function Field(props: { label: string; children: ReactNode; hint?: string; full?: boolean }) {
  return (
    <label className={`field ${props.full ? "field-full" : ""}`}>
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  );
}

/** Progress ring: value 0..1 or null when nothing was scheduled. */
export function Ring(props: {
  value: number | null;
  label: string;
  sub?: string;
  size?: number;
  color?: string;
}) {
  const size = props.size ?? 132;
  const stroke = Math.max(8, Math.round(size / 11));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = props.value === null ? 0 : Math.max(0, Math.min(1, props.value));
  const pct = props.value === null ? "–" : `${Math.round(v * 100)}%`;
  return (
    <div className="ring" style={{ width: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${props.label} ${pct}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={props.color ?? "var(--accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * v} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dasharray 400ms ease" }}
        />
        <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="ring-pct" fontSize={size / 5}>
          {pct}
        </text>
      </svg>
      <div className="ring-label">{props.label}</div>
      {props.sub && <div className="ring-sub">{props.sub}</div>}
    </div>
  );
}

/** Chip input with autocomplete; Enter or comma adds, Backspace on empty removes. */
export function TagInput(props: {
  value: string[];
  onChange: (v: string[]) => void;
  suggestions: string[];
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lower = props.value.map((v) => v.toLowerCase());
  const matches = props.suggestions
    .filter((s) => !lower.includes(s.toLowerCase()) && s.toLowerCase().includes(text.toLowerCase()))
    .slice(0, 8);
  const add = (t: string) => {
    const v = t.trim().replace(/,$/, "");
    if (v && !lower.includes(v.toLowerCase())) props.onChange([...props.value, v]);
    setText("");
  };
  return (
    <div className="tag-input" onClick={() => inputRef.current?.focus()}>
      {props.value.map((t) => (
        <span key={t} className="chip">
          {t}
          <button
            type="button"
            className="chip-x"
            onClick={() => props.onChange(props.value.filter((x) => x !== t))}
            aria-label={`Remove ${t}`}
          >
            ×
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        value={text}
        placeholder={props.value.length ? "" : props.placeholder}
        onChange={(e) => {
          if (e.target.value.endsWith(",")) add(e.target.value);
          else setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setTimeout(() => setOpen(false), 150);
          if (text.trim()) add(text);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (text.trim()) add(text);
          } else if (e.key === "Backspace" && !text && props.value.length) {
            props.onChange(props.value.slice(0, -1));
          }
        }}
      />
      {open && text && matches.length > 0 && (
        <div className="suggest">
          {matches.map((m) => (
            <div key={m} className="suggest-item" onMouseDown={(e) => (e.preventDefault(), add(m))}>
              {m}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Empty(props: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{props.title}</div>
      {props.children && <div className="empty-text">{props.children}</div>}
      {props.action}
    </div>
  );
}

export function StatusBadge(props: { status: string; daysOverdue?: number }) {
  const map: Record<string, [string, string]> = {
    overdue: ["Overdue", "badge-red"],
    due_soon: ["Due soon", "badge-amber"],
    ok: ["On track", "badge-green"],
    snoozed: ["Snoozed", "badge-gray"],
    none: ["No cadence", "badge-gray"],
  };
  const [label, cls] = map[props.status] ?? ["", ""];
  return (
    <span className={`badge ${cls}`}>
      {label}
      {props.status === "overdue" && props.daysOverdue ? ` · ${props.daysOverdue}d` : ""}
    </span>
  );
}

export function PointsPicker(props: { max: number; value: number; onChange: (v: number) => void; small?: boolean }) {
  return (
    <div className={`points ${props.small ? "points-sm" : ""}`} role="radiogroup">
      {Array.from({ length: props.max + 1 }, (_, i) => i).map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={props.value === i}
          className={`pt ${props.value === i ? "pt-on" : ""} ${i > 0 && i <= props.value ? "pt-fill" : ""}`}
          onClick={() => props.onChange(i)}
          title={`${i} / ${props.max}`}
        >
          {i}
        </button>
      ))}
    </div>
  );
}

export function confirmAction(message: string): boolean {
  return window.confirm(message);
}

/**
 * European date field: shows and accepts dd-mm-yyyy, with a calendar button.
 * `value` and `onChange` use YYYY-MM-DD ("" = empty).
 */
export function DateInput(props: { value: string; onChange: (v: string) => void; min?: string; max?: string; allowEmpty?: boolean }) {
  const [text, setText] = useState(formatNumeric(props.value));
  const pickerRef = useRef<HTMLInputElement>(null);
  useEffect(() => setText(formatNumeric(props.value)), [props.value]);
  const commit = () => {
    if (!text.trim() && props.allowEmpty) {
      if (props.value) props.onChange("");
      return;
    }
    const parsed = parseNumeric(text);
    if (parsed && (!props.min || parsed >= props.min) && (!props.max || parsed <= props.max)) {
      if (parsed !== props.value) props.onChange(parsed);
      setText(formatNumeric(parsed));
    } else {
      setText(formatNumeric(props.value));
    }
  };
  return (
    <div className="date-input">
      <input
        value={text}
        placeholder="dd-mm-yyyy"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
      <button
        type="button"
        className="date-btn"
        aria-label="Pick a date"
        onClick={() => {
          const el = pickerRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
          try {
            el?.showPicker?.();
          } catch {
            el?.focus();
          }
        }}
      >
        ▦
      </button>
      <input
        ref={pickerRef}
        type="date"
        className="date-native"
        tabIndex={-1}
        value={props.value}
        min={props.min}
        max={props.max}
        onChange={(e) => e.target.value && props.onChange(e.target.value)}
      />
    </div>
  );
}

/** 24-hour time field (HH:MM). `value` "" = empty when allowEmpty. */
export function TimeInput(props: { value: string; onChange: (v: string) => void; allowEmpty?: boolean }) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  const commit = () => {
    if (!text.trim() && props.allowEmpty) {
      if (props.value) props.onChange("");
      return;
    }
    const t = parseTime(text);
    if (t) {
      if (t !== props.value) props.onChange(t);
      setText(t);
    } else setText(props.value);
  };
  return (
    <input
      className="time-input"
      value={text}
      placeholder="hh:mm"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

export function Avatar(props: { first: string; last: string; photo?: string | null; large?: boolean }) {
  const cls = `avatar ${props.large ? "avatar-lg" : ""}`;
  if (props.photo) return <img className={`${cls} avatar-img`} src={props.photo} alt="" />;
  return <div className={cls}>{`${props.first[0] ?? ""}${props.last[0] ?? ""}`.toUpperCase()}</div>;
}

/** Reads an image file and returns a square-cropped 256 px JPEG data URL. */
export function imageFileToDataUrl(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image"));
    };
    img.src = url;
  });
}
