import { toast } from '../state.js';

export function Toast() {
  const value = toast.value;
  if (value === null) return null;
  return (
    <div role="status" aria-live="polite" class={`toast toast-${value.kind}`}>
      {value.message}
    </div>
  );
}
