import { createRootRoute, createRoute, createRouter, Link, Outlet, redirect } from '@tanstack/react-router';
import type { FC } from 'react';
import { Explorer } from './explorer/Explorer';
import { Linkage } from './linkage/Linkage';
import { validateGroupsSearch } from './owners/GroupsReport';
import { OwnersPage } from './owners/OwnersPage';
import { RulesPage } from './owners/RulesPage';
import { MethodPage } from './methods/MethodDialog';
import { METHODS } from './methods/methods';
import { history, parseSearch, stringifySearch, validateSearch } from './records/route';
import { EarningsPage } from './reports/earnings/EarningsPage';
import { EconomyPage } from './reports/economy/EconomyPage';
import { EARNINGS_REPORT_PAGE, ECONOMY_REPORT_PAGE, OWNERS_REPORT_PAGE, REGISTRATIONS_REPORT_PAGE, RULES_REPORT_PAGE, WHERE_REPORT_PAGE } from './reports/paths';
import { RegistrationsPage } from './reports/registrations/RegistrationsPage';
import { WherePage } from './reports/where/WherePage';
import { Room } from './room';
import { About } from './site/About';
import { Home } from './site/Home';
import { SiteHeader } from './site/SiteHeader';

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

/** Where pages are now, by where links to them may still point. The sections of a page keep their names, so its hash goes along. */
const MOVED: Record<string, string> = {
  '/how-we-estimate': METHODS.booking.page,
  '/reports/prices': METHODS.prices.page,
  '/dashboards/registration': REGISTRATIONS_REPORT_PAGE,
  '/dashboards/registrations': REGISTRATIONS_REPORT_PAGE,
  '/dashboards/owners': '/explore/dwellings',
  '/dashboards/airbnb-listings': '/explore/listings',
  '/dashboards/housing-stock': '/explore/parcels',
  '/admin': '/admin/linkage',
  '/linkage': '/admin/linkage',
};

/** The report that answers each question of `/reports/short-term-rentals`, by the question's hash. */
const SPLIT: Record<string, string> = {
  q1: EARNINGS_REPORT_PAGE,
  q2: OWNERS_REPORT_PAGE,
  q3: EARNINGS_REPORT_PAGE,
  q4: EARNINGS_REPORT_PAGE,
  q6: EARNINGS_REPORT_PAGE,
  q7: ECONOMY_REPORT_PAGE,
  q9: ECONOMY_REPORT_PAGE,
  q10: EARNINGS_REPORT_PAGE,
};

const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: '/', component: Home }),
  // One route with or without a type, so changing tables keeps the explorer's filters and map.
  createRoute({ getParentRoute: () => root, path: '/explore/{-$type}', component: Explorer }),
  createRoute({ getParentRoute: () => root, path: '/about', component: About }),
  createRoute({ getParentRoute: () => root, path: METHODS.booking.page, component: () => <MethodPage method="booking" /> }),
  createRoute({ getParentRoute: () => root, path: METHODS.prices.page, component: () => <MethodPage method="prices" /> }),
  createRoute({ getParentRoute: () => root, path: '/admin/linkage', component: Linkage }),
  createRoute({ getParentRoute: () => root, path: WHERE_REPORT_PAGE, component: WherePage }),
  owners,
  createRoute({ getParentRoute: () => root, path: EARNINGS_REPORT_PAGE, component: EarningsPage }),
  createRoute({ getParentRoute: () => root, path: ECONOMY_REPORT_PAGE, component: EconomyPage }),
  exampleRules,
  createRoute({ getParentRoute: () => root, path: REGISTRATIONS_REPORT_PAGE, component: RegistrationsPage }),
  createRoute({
    getParentRoute: () => root,
    path: '/reports/short-term-rentals',
    beforeLoad: ({ search, location }) => {
      throw redirect({ to: SPLIT[location.hash] ?? WHERE_REPORT_PAGE, search });
    },
  }),
  ...Object.entries(MOVED).map(([path, to]) =>
    createRoute({
      getParentRoute: () => root,
      path,
      beforeLoad: ({ search, location }) => {
        throw redirect({ to, search, hash: location.hash });
      },
    }),
  ),
]);

export const router = createRouter({ routeTree, history, parseSearch, stringifySearch });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
