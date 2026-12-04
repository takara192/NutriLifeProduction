import { Children, isValidElement, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import "./nutri-controls.css";

const layers: HTMLElement[] = [];
let oldOverflow = "";
let oldInert = false;

export function NutriModal({ title, close, busy = false, children, className = "" }: {
  title: string; close: () => void; busy?: boolean; children: ReactNode; className?: string;
}) {
  const id = useId();
  const overlay = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const state = useRef({ close, busy });
  state.current = { close, busy };

  useLayoutEffect(() => {
    const layer = overlay.current!;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.getElementById("root");
    if (!layers.length) {
      oldOverflow = document.body.style.overflow;
      oldInert = root?.inert ?? false;
      document.body.style.overflow = "hidden";
      if (root) root.inert = true;
    }
    layers.at(-1)?.setAttribute("inert", "");
    layers.push(layer);
    heading.current?.focus({ preventScroll: true });

    function dismiss() {
      if (layers.at(-1) === layer && !state.current.busy) state.current.close();
    }
    function keyboard(event: KeyboardEvent) {
      if (layers.at(-1) !== layer) return;
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
      }
      if (event.key !== "Tab") return;
      const items = Array.from(layer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [tabindex="0"]',
      )).filter((item) => item.getClientRects().length);
      if (!items.length) { event.preventDefault(); return; }
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0])?.focus();
      }
    }
    window.addEventListener("keydown", keyboard);
    window.addEventListener("nutrimate:close-overlay", dismiss);
    return () => {
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("nutrimate:close-overlay", dismiss);
      const wasTop = layers.at(-1) === layer;
      layers.splice(layers.indexOf(layer), 1);
      layers.at(-1)?.removeAttribute("inert");
      if (!layers.length) {
        document.body.style.overflow = oldOverflow;
        if (root) root.inert = oldInert;
      }
      if (wasTop && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(<div ref={overlay} className="nutri-overlay" data-nutri-overlay
    onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget && !busy) close(); }}
    onSubmit={(event) => event.stopPropagation()}>
    <section role="dialog" aria-modal="true" aria-labelledby={id} className={`nutri-sheet ${className}`}>
      <header className="nutri-sheet-heading">
        <h2 id={id} tabIndex={-1} ref={heading}>{title}</h2>
        <button className="nutri-control nutri-icon" type="button" disabled={busy} onClick={close} aria-label="Đóng">×</button>
      </header>
      {children}
    </section>
  </div>, document.body);
}

type ConfirmRequest = { title: string; message: string; action: string; danger: boolean; resolve: (value: boolean) => void };
let pending: ConfirmRequest | null = null;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const getConfirmation = () => pending;

export function confirmAction(message: string, { title = "Xác nhận thao tác", action = "Tiếp tục", danger = false } = {}) {
  if (pending) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => { pending = { title, message, action, danger, resolve }; publish(); });
}

export function cancelConfirmation() {
  const request = pending;
  if (!request) return;
  pending = null;
  publish();
  request.resolve(false);
}

export function NutriConfirmationHost() {
  const request = useSyncExternalStore(subscribe, getConfirmation);
  if (!request) return null;
  function finish(value: boolean) {
    if (pending !== request) return;
    pending = null;
    publish();
    request?.resolve(value);
  }
  return <NutriModal title={request.title} close={() => finish(false)}>
    <p className="nutri-sheet-copy">{request.message}</p>
    <div className="nutri-actions">
      <button className="nutri-control" type="button" onClick={() => finish(false)}>Hủy</button>
      <button className={`nutri-control ${request.danger ? "nutri-danger" : "nutri-primary"}`} type="button" onClick={() => finish(true)}>{request.action}</button>
    </div>
  </NutriModal>;
}

type ValueChange = (event: { target: { value: string } }) => void;
type FieldProps = { value: string; onChange: ValueChange; disabled?: boolean; required?: boolean; className?: string; "aria-label"?: string; min?: string; max?: string };
type ChoiceProps = Omit<FieldProps, "value" | "onChange"> & {
  value?: string | number; defaultValue?: string | number; onChange?: ValueChange; id?: string; name?: string; children: ReactNode;
  "aria-invalid"?: boolean;
};

export function ChoiceField({ value, defaultValue, onChange, disabled, className, children, id, name,
  "aria-label": label = "Chọn mục", "aria-invalid": invalid }: ChoiceProps) {
  const [local, setLocal] = useState(String(defaultValue ?? ""));
  const [open, setOpen] = useState(false);
  const options = Children.toArray(children).flatMap((item) => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>(item)) return [];
    const { value: option, children: caption, disabled: unavailable } = item.props;
    return [{ value: String(option ?? caption ?? ""), caption, disabled: unavailable }];
  });
  const selected = String(value ?? local);
  return <>
    {name && <input type="hidden" name={name} value={selected} disabled={disabled} />}
    <button type="button" id={id} className={`nutri-control nutri-trigger ${className ?? ""}`} disabled={disabled}
      aria-label={label === "Chọn mục" ? undefined : label} aria-invalid={invalid} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <span>{options.find((item) => item.value === selected)?.caption ?? label}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <NutriModal title={label} close={() => setOpen(false)}>
      <div className="nutri-options">{options.map((option) => <button type="button" key={option.value} disabled={option.disabled}
        className="nutri-control" aria-pressed={option.value === selected} onClick={() => {
          setLocal(option.value); setOpen(false); onChange?.({ target: { value: option.value } });
        }}><span>{option.caption}</span>{option.value === selected && <span aria-hidden="true">✓</span>}</button>)}</div>
    </NutriModal>}
  </>;
}

function atDate(year: number, month: number, day: number) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}
const pair = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${pair(m)}-${pair(d)}`;
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

export function DateField({ value, onChange, disabled, required, className, min, max, triggerText, "aria-label": label = "Chọn ngày" }: FieldProps & { triggerText?: string }) {
  const [open, setOpen] = useState(false);
  const [[year, month], setMonth] = useState([2000, 1]);
  const [jumpYear, setJumpYear] = useState("");
  const [jumpError, setJumpError] = useState(false);
  const currentDay = today();
  const start = (atDate(year, month, 1).getUTCDay() + 6) % 7;
  const count = atDate(year, month + 1, 0).getUTCDate();
  function pick(date: string) { onChange({ target: { value: date } }); setOpen(false); }
  function openAt(date: string) {
    const [y, m] = date.split("-").map(Number);
    setMonth([y, m]); setJumpYear(String(y)); setJumpError(false);
  }
  function changeMonth(delta: number) {
    const next = atDate(year, month + delta, 1);
    openAt(iso(next.getUTCFullYear(), next.getUTCMonth() + 1, 1));
  }
  function jump() {
    const next = Number(jumpYear);
    if (!/^\d{1,4}$/.test(jumpYear) || next < 1 || next > 9999) { setJumpError(true); return; }
    openAt(iso(next, month, 1));
  }
  return <>
    <button type="button" className={`nutri-control nutri-trigger ${className ?? ""}`} disabled={disabled} aria-label={label}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => { openAt(value || currentDay); setOpen(true); }}>
      <span>{triggerText ?? (value ? value.split("-").reverse().join("/") : label)}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <NutriModal title={label} close={() => setOpen(false)}>
      <div className="nutri-calendar-nav">
        <button className="nutri-control nutri-icon" type="button" aria-label="Tháng trước" disabled={year === 1 && month === 1} onClick={() => changeMonth(-1)}>‹</button>
        <strong aria-live="polite">Tháng {month} · {year}</strong>
        <button className="nutri-control nutri-icon" type="button" aria-label="Tháng sau" disabled={year === 9999 && month === 12} onClick={() => changeMonth(1)}>›</button>
      </div>
      <div className="nutri-calendar">{weekdays.map((day) => <span key={day}>{day}</span>)}
        {Array.from({ length: start }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
        {Array.from({ length: count }, (_, index) => {
          const day = index + 1;
          const date = iso(year, month, day);
          return <button className="nutri-control" type="button" key={date} aria-label={`${day}/${month}/${year}`} aria-pressed={date === value}
            aria-current={date === currentDay ? "date" : undefined} disabled={Boolean((min && date < min) || (max && date > max))} onClick={() => pick(date)}>{day}</button>;
        })}
      </div>
      <div className="nutri-calendar-jump">
        <input className="nutri-input" inputMode="numeric" aria-label="Năm cần xem" maxLength={4} value={jumpYear} onChange={(event) => setJumpYear(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); jump(); } }} />
        <button className="nutri-control" type="button" onClick={jump}>Đến năm</button>
      </div>
      {jumpError && <p className="nutri-field-error" role="alert">Nhập năm từ 1 đến 9999.</p>}
      {!required && value && <div className="nutri-actions"><button className="nutri-control" type="button" onClick={() => pick("")}>Xóa ngày</button></div>}
    </NutriModal>}
  </>;
}

export function TimeField({ value, onChange, disabled, className, "aria-label": label = "Chọn giờ" }: FieldProps) {
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState("");
  const [minute, setMinute] = useState("");
  const [error, setError] = useState(false);
  function start() {
    const [h, m] = (value || "00:00").split(":");
    setHour(h); setMinute(m); setError(false); setOpen(true);
  }
  return <>
    <button type="button" className={`nutri-control nutri-trigger ${className ?? ""}`} disabled={disabled} aria-label={label}
      aria-haspopup="dialog" aria-expanded={open} onClick={start}>
      <span>{value || label}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <NutriModal title={label} close={() => setOpen(false)}>
      <form onSubmit={(event) => {
        event.preventDefault(); event.stopPropagation();
        if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || Number(hour) > 23 || Number(minute) > 59) { setError(true); return; }
        onChange({ target: { value: `${pair(Number(hour))}:${pair(Number(minute))}` } }); setOpen(false);
      }}>
        <div className="nutri-clock">
          <label>Giờ<input className="nutri-input" inputMode="numeric" maxLength={2} value={hour} onChange={(event) => setHour(event.target.value)} /></label>
          <label>Phút<input className="nutri-input" inputMode="numeric" maxLength={2} value={minute} onChange={(event) => setMinute(event.target.value)} /></label>
        </div>
        {error && <p className="nutri-field-error" role="alert">Nhập giờ từ 00 đến 23 và phút từ 00 đến 59.</p>}
        <div className="nutri-actions"><button type="button" className="nutri-control" onClick={() => setOpen(false)}>Hủy</button>
          <button type="submit" className="nutri-control nutri-primary">Dùng giờ này</button></div>
      </form>
    </NutriModal>}
  </>;
}
