import { create } from 'zustand';

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone?: 'info' | 'success' | 'error';
}

interface ToastState {
  toasts: ToastItem[];
  push: (t: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (t) => set((s) => ({ toasts: [...s.toasts, { ...t, id: nextId++ }] })),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Show a toast from anywhere: toast({ title: 'Saved', tone: 'success' }). */
export function toast(t: Omit<ToastItem, 'id'>): void {
  useToastStore.getState().push(t);
}
