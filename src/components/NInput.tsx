/* An uncontrolled input that commits on the native `change` event: on blur or Enter for text, on release for a range.
   This keeps the legacy app's save timing (no save on every keystroke, no heavy work while dragging a slider). */
import { useEffect, useRef, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'defaultValue'> & {
  value: string | number;
  onCommit: (value: string, el: HTMLInputElement) => void;
};

export function NInput({ value, onCommit, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const cb = useRef(onCommit); cb.current = onCommit;
  useEffect(() => {
    const el = ref.current!;
    const fn = () => cb.current(el.value, el);
    el.addEventListener('change', fn);
    return () => el.removeEventListener('change', fn);
  }, []);
  // show outside changes (another action, undo) unless the coach is typing here
  useEffect(() => { const el = ref.current!; if (document.activeElement !== el || el.type === 'range') el.value = String(value ?? ''); }, [value]);
  return <input ref={ref} defaultValue={value} {...rest} />;
}
