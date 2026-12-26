import { useEffect, useRef, useState, type FC } from 'react';

/** Where the reader is: how much of each section has gone under the top bar, from 0 to 1, and which one is being read. */
interface Reading {
  progress: number[];
  /** -1 above the first section. */
  current: number;
}

const START: Reading = { progress: [], current: -1 };

/** The page's sections in order, each filling as it is read, and a click to jump to it. A phone shows only the name of the current one. */
export const SectionBar: FC<{ sections: { id: string; name: string }[] }> = ({ sections }) => {
  const nav = useRef<HTMLElement>(null);
  const [{ progress, current }, setReading] = useState(START);

  /** The scrolling page, and the line its sections pass under: the bottom of the bar that stays on top. */
  const frame = () => {
    const page = nav.current?.closest('main');
    const bar = nav.current?.parentElement;
    return page && bar ? { page, line: page.getBoundingClientRect().top + bar.offsetHeight } : null;
  };

  useEffect(() => {
    const found = frame();
    if (!found) return;
    const { page } = found;
    const read = () => {
      const line = frame()?.line ?? 0;
      const atEnd = page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
      const next = sections.map(({ id }) => {
        const box = document.getElementById(id)?.getBoundingClientRect();
        return atEnd ? 1 : box ? Math.round(100 * Math.min(1, Math.max(0, (line - box.top) / box.height))) / 100 : 0;
      });
      // A section is current once its title is just under the bar.
      const passed = sections.filter(({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= line + 60).length;
      setReading({ progress: next, current: atEnd ? sections.length - 1 : passed - 1 });
    };
    read();
    page.addEventListener('scroll', read, { passive: true });
    // Opening a part, or adding a group, changes how tall the sections are.
    const resized = new ResizeObserver(read);
    sections.forEach(({ id }) => {
      const section = document.getElementById(id);
      if (section) resized.observe(section);
    });
    return () => {
      page.removeEventListener('scroll', read);
      resized.disconnect();
    };
  }, [sections]);

  const jump = (id: string) => {
    const found = frame();
    const section = document.getElementById(id);
    if (!found || !section) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    found.page.scrollTo({ top: found.page.scrollTop + section.getBoundingClientRect().top - found.line - 16, behavior: still ? 'auto' : 'smooth' });
  };

  return (
    <nav ref={nav} aria-label="Sections" className="pb-2">
      <p className="pb-0.5 text-xs font-medium sm:hidden" aria-hidden>
        {sections[current]?.name ?? 'Sections'}
      </p>
      <ol className="flex gap-1">
        {sections.map(({ id, name }, i) => (
          <li key={id} className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => jump(id)}
              aria-label={name}
              aria-current={i === current ? 'location' : undefined}
              title={name}
              className={`block w-full py-1.5 text-left text-xs sm:py-0.5 ${i === current ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <span className="hidden truncate pb-1 sm:block">{name}</span>
              <span className="bg-foreground/15 block h-1 overflow-hidden rounded-full">
                <span className="bg-foreground/70 block h-full" style={{ width: `${100 * (progress[i] ?? 0)}%` }} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
};
