import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@sqlrooms/ui';
import { Link } from '@tanstack/react-router';
import type { FC } from 'react';
import { tabClass } from '../components/tabs';
import { YourAssumptions } from '../estimates/Estimated';
import { dashboardPage, DASHBOARDS } from '../dashboards/dashboards';
import { useRoute } from '../records/route';
import { REPORTS } from '../reports/reports';
import { useRoomStore } from '../store';

/** The bar at the top of every page: the site's name, and its sections. */
export const SiteHeader: FC = () => {
  const { page } = useRoute();
  const newer = useRoomStore((s) => s.dataInit.newer);
  const link = (section: string) => tabClass(page.startsWith(section));
  return (
    <header className="bg-background flex h-12 w-full shrink-0 items-center gap-4 border-b px-4 text-sm sm:gap-6 lg:px-8">
      <Link to="/" className="font-semibold whitespace-nowrap">
        <span className="sm:hidden">Home</span>
        <span className="hidden sm:inline">Anchorage Housing</span>
      </Link>
      <nav className="flex flex-1 gap-3 sm:gap-5">
        <Link to="/explore/{-$type}" className={link('/explore')}>
          Explore
        </Link>
        <Menu label="Dashboards" className={link('/dashboards')} items={DASHBOARDS.map((d) => ({ page: dashboardPage(d.slug), label: d.title }))} />
        <Menu label="Reports" className={link('/reports')} items={REPORTS.map((r) => ({ page: r.page, label: r.topic }))} />
        <Link to="/about" className={link('/about')}>
          About
        </Link>
      </nav>
      <YourAssumptions />
      {newer && (
        <button type="button" onClick={() => window.location.reload()} className="text-primary text-xs whitespace-nowrap underline">
          Newer data is ready. Reload
        </button>
      )}
    </header>
  );
};

/** `modal` is off so the page behind keeps its scrollbar while the menu is open. */
const Menu: FC<{ label: string; className: string; items: { page: string; label: string }[] }> = ({ label, className, items }) => (
  <DropdownMenu modal={false}>
    <DropdownMenuTrigger className={`${className} data-[state=open]:text-foreground flex items-center gap-1`}>
      {label}
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start">
      {items.map((item) => (
        <DropdownMenuItem key={item.page} asChild>
          <Link to={item.page}>{item.label}</Link>
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);
