import { create } from 'zustand';

export interface ToastAction {
  label: string;
  /** What the action does, for screen readers (Radix `altText`). */
  altText: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  /** A button in the toast (e.g. Undo); clicking it closes the toast. */
  action?: ToastAction;
  /** Called once when the toast goes away (timeout, swipe, action or `dismiss`). */
  onDismiss?: () => void;
}

interface ToastState {
  toasts: ToastItem[];
  push: (t: Omit<ToastItem, 'id'>) => number;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { ...t, id }] }));
    return id;
  },
  dismiss: (id) => {
    const gone = get().toasts.find((t) => t.id === id);
    if (!gone) return;
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    gone.onDismiss?.();
  },
}));

/** Show a toast from anywhere: toast({ title: 'Saved', tone: 'success' }). Returns its id. */
export function toast(t: Omit<ToastItem, 'id'>): number {
  return useToastStore.getState().push(t);
}

export function dismissToast(id: number): void {
  useToastStore.getState().dismiss(id);
}
