import { createRootRoute, createRoute, createRouter, Link, Outlet, redirect } from '@tanstack/react-router';
import type { FC } from 'react';
import { dashboardPage, DASHBOARDS, REGISTRATIONS_SLUG } from './dashboards/dashboards';
import { DashboardPage } from './dashboards/DashboardPage';
import { RegistrationsPage } from './dashboards/registrations/RegistrationsPage';
import { Explorer } from './explorer/Explorer';
import { validateIncentiveSearch } from './incentive/settings';
import { IncentivePage } from './incentive/IncentivePage';
import { Linkage } from './linkage/Linkage';
import { validateGroupsSearch } from './owners/GroupsReport';
import { OwnersPage } from './owners/OwnersPage';
import { RulesPage } from './owners/RulesPage';
import { PricesPage } from './prices/PricesPage';
import { EstimatesPage } from './estimates/EstimatesPage';
import { history, parseSearch, stringifySearch, validateSearch } from './records/route';
import { ESTIMATES_PAGE, INCENTIVE_REPORT_PAGE, OWNERS_REPORT_PAGE, PRICES_REPORT_PAGE, RULES_REPORT_PAGE, STR_REPORT_PAGE } from './reports/paths';
import { Room } from './room';
import { About } from './site/About';
import { Home } from './site/Home';
import { SiteHeader } from './site/SiteHeader';
import { Story } from './story/Story';

const NotFound: FC = () => (
  <main className="bg-background h-full w-full overflow-y-auto">
    <SiteHeader />
    <div className="mx-auto max-w-6xl px-4 py-14 lg:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">There is no page here</h1>
      <p className="text-muted-foreground mt-3">
        The link may be mistyped. Start from the{' '}
        <Link to="/" className="text-foreground underline">
          homepage
        </Link>{' '}
        or{' '}
        <Link to="/explore/{-$type}" className="text-foreground underline">
          explore the data
        </Link>
        .
      </p>
    </div>
  </main>
);

/** Every page sits in `Room`, which holds the database and the record dialogs, so both outlive a change of page. */
const root = createRootRoute({
  validateSearch,
  notFoundComponent: NotFound,
  component: () => (
    <Room>
      <Outlet />
    </Room>
  ),
});

const dashboard = createRoute({
  getParentRoute: () => root,
  path: '/dashboards/$slug',
  component: function Dashboard() {
    const { slug } = dashboard.useParams();
    const found = DASHBOARDS.find((d) => d.slug === slug);
    return found?.preset ? <DashboardPage dashboard={found} preset={found.preset} /> : <NotFound />;
  },
});

const owners = createRoute({
  getParentRoute: () => root,
  path: OWNERS_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Owners() {
    return <OwnersPage search={owners.useSearch()} />;
  },
});

const exampleRules = createRoute({
  getParentRoute: () => root,
  path: RULES_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function ExampleRules() {
    return <RulesPage search={exampleRules.useSearch()} />;
  },
});

const incentive = createRoute({
  getParentRoute: () => root,
  path: INCENTIVE_REPORT_PAGE,
  validateSearch: validateIncentiveSearch,
  component: function Incentive() {
    return <IncentivePage search={incentive.useSearch()} />;
  },
});

const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: '/', component: Home }),
  // One route with or without a type, so changing tables keeps the explorer's filters and map.
  createRoute({ getParentRoute: () => root, path: '/explore/{-$type}', component: Explorer }),
  createRoute({ getParentRoute: () => root, path: '/about', component: About }),
  createRoute({ getParentRoute: () => root, path: ESTIMATES_PAGE, component: EstimatesPage }),
  createRoute({ getParentRoute: () => root, path: '/admin/linkage', component: Linkage }),
  createRoute({
    getParentRoute: () => root,
    path: '/admin',
    beforeLoad: () => {
      throw redirect({ to: '/admin/linkage' });
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/linkage',
    beforeLoad: () => {
      throw redirect({ to: '/admin/linkage' });
    },
  }),
  createRoute({ getParentRoute: () => root, path: STR_REPORT_PAGE, component: Story }),
  owners,
  exampleRules,
  incentive,
  createRoute({ getParentRoute: () => root, path: PRICES_REPORT_PAGE, component: PricesPage }),
  createRoute({ getParentRoute: () => root, path: dashboardPage(REGISTRATIONS_SLUG), component: RegistrationsPage }),
  createRoute({
    getParentRoute: () => root,
    path: '/dashboards/registration',
    beforeLoad: ({ search, location }) => {
      throw redirect({ to: dashboardPage(REGISTRATIONS_SLUG), search, hash: location.hash });
    },
  }),
  dashboard,
]);

export const router = createRouter({ routeTree, history, parseSearch, stringifySearch });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
