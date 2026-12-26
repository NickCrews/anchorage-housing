import type { FC, ReactNode } from 'react';
import { SiteHeader } from '../site/SiteHeader';
import { Workspace } from '../workspace/Workspace';
import type { Dashboard } from './dashboards';

/** One dashboard: its title over the workspace, started from its preset, or over `children`. */
export const DashboardPage: FC<{ dashboard: Dashboard; /** Links to the dashboard's other pages. */ tabs?: ReactNode; children?: ReactNode }> = ({ dashboard, tabs, children }) => (
  <main className="bg-background flex h-full w-full flex-col">
    <SiteHeader />
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b px-4 py-2 lg:px-8">
      <h1 className="text-lg font-semibold tracking-tight">{dashboard.title}</h1>
      {tabs ?? <p className="text-muted-foreground text-sm">{dashboard.summary}</p>}
    </div>
    {children ?? <Workspace key={dashboard.slug} preset={dashboard.preset} />}
  </main>
);
