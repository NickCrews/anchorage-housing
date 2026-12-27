import type { FC, ReactNode } from 'react';

import { useRoomStore } from '../store';
import { METHODS, type Method } from './methods';

/** Words that open a method in a dialog, so a reader keeps their place. Its page opens instead in a new tab, as from any link. */
export const MethodLink: FC<{ method: Method; children: ReactNode }> = ({ method, children }) => {
  const show = useRoomStore((s) => s.methods.show);
  return (
    <a
      href={METHODS[method].page}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        show(method);
      }}
      className="text-foreground underline decoration-dotted underline-offset-2"
    >
      {children}
    </a>
  );
};
