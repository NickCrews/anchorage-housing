import type { StateCreator } from 'zustand';

import type { Method } from './methods';

export type MethodsSliceState = {
  methods: {
    /** The method open in a dialog. */
    shown: Method | null;
    show: (method: Method) => void;
    close: () => void;
  };
};

export function createMethodsSlice(): StateCreator<MethodsSliceState, [], [], MethodsSliceState> {
  return (set) => {
    const shown = (method: Method | null) => set((s) => ({ methods: { ...s.methods, shown: method } }));
    return { methods: { shown: null, show: shown, close: () => shown(null) } };
  };
}
