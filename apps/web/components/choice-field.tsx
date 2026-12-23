"use client";

import { Check, ChevronDown, X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

type Option = { value: string; label: string };
type Props = {
  label: string;
  options: Option[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  icon?: ReactNode;
  hideLabel?: boolean;
  className?: string;
};

export function ChoiceField({
  label, options, value, defaultValue, onChange, name, icon, hideLabel, className = "",
}: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const current = options.find(option => option.value === (value ?? uncontrolled)) ?? options[0];

  function open() {
    const sheet = dialog.current;
    if (!sheet || !current || sheet.open) return;
    sheet.showModal();
    sheet.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }

  function choose(next: string) {
    dialog.current?.close();
    if (value === undefined) setUncontrolled(next);
    onChange?.(next);
  }

  function navigate(event: KeyboardEvent<HTMLUListElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
    if (!buttons.length) return;
    const index = buttons.findIndex(button => button === document.activeElement);
    const step = event.key === "ArrowUp" ? -1 : 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      (index + step + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next]?.focus();
  }

  return <div className={`choice-field ${className}`}>
    {!hideLabel && <span className="choice-label">{label}</span>}
    {name && <input type="hidden" name={name} value={current?.value ?? ""} />}
    <button ref={trigger} type="button" className="choice-trigger" aria-haspopup="dialog" aria-controls={id}
      aria-label={current ? `${label}: ${current.label}` : label} disabled={!current} onClick={open}>
      {icon}<span>{current?.label ?? "Select an option"}</span><ChevronDown size={16} aria-hidden />
    </button>
    <dialog ref={dialog} id={id} className="choice-dialog" aria-labelledby={`${id}-title`}
      onClose={() => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); }}
      onClick={event => { if (event.currentTarget === event.target) event.currentTarget.close(); }}>
      <div className="choice-surface">
        <div className="choice-heading">
          <h2 id={`${id}-title`}>{label}</h2>
          <button type="button" className="choice-close" aria-label="Close picker" onClick={() => dialog.current?.close()}>
            <X size={19} aria-hidden />
          </button>
        </div>
        <ul className="choice-options" onKeyDown={navigate}>
          {options.map(option => <li key={option.value}>
            <button type="button" aria-pressed={option.value === current?.value} onClick={() => choose(option.value)}>
              <span>{option.label}</span>{option.value === current?.value && <Check size={18} aria-hidden />}
            </button>
          </li>)}
        </ul>
      </div>
    </dialog>
  </div>;
}
