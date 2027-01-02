import { createRootRoute, createRoute, createRouter, Link, Outlet, redirect } from '@tanstack/react-router';
import type { FC } from 'react';
import { Explorer } from './explorer/Explorer';
import { Linkage } from './linkage/Linkage';
import { OwnersPage } from './owners/OwnersPage';
import { RulesPage } from './owners/RulesPage';
import { MethodPage } from './methods/MethodDialog';
import { METHODS } from './methods/methods';
import { history, parseSearch, stringifySearch, validateSearch } from './records/route';
import { EarningsPage } from './reports/earnings/EarningsPage';
import { EconomyPage } from './reports/economy/EconomyPage';
import { validateGroupsSearch } from './reports/areas';
import { HousingPage } from './reports/housing/HousingPage';
import { OwnershipPage } from './reports/ownership/OwnershipPage';
import {
  EARNINGS_REPORT_PAGE, ECONOMY_REPORT_PAGE, HOUSING_REPORT_PAGE, INCENTIVE_REPORT_PAGE, OWNERS_REPORT_PAGE, OWNERSHIP_REPORT_PAGE, REGISTRATIONS_REPORT_PAGE, RENT_REPORT_PAGE, RULES_REPORT_PAGE, TAX_REPORT_PAGE, WHERE_REPORT_PAGE,
} from './reports/paths';
import { TaxPage } from './reports/taxes/TaxPage';
import { IncentivePage } from './reports/incentive/IncentivePage';
import { validateIncentiveSearch } from './reports/incentive/settings';
import { RegistrationsPage } from './reports/registrations/RegistrationsPage';
import { RentPage } from './reports/rent/RentPage';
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

const incentive = createRoute({
  getParentRoute: () => root,
  path: INCENTIVE_REPORT_PAGE,
  validateSearch: validateIncentiveSearch,
  component: function Incentive() {
    return <IncentivePage search={incentive.useSearch()} />;
  },
});

const housing = createRoute({
  getParentRoute: () => root,
  path: HOUSING_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Housing() {
    return <HousingPage search={housing.useSearch()} />;
  },
});

const ownership = createRoute({
  getParentRoute: () => root,
  path: OWNERSHIP_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Ownership() {
    return <OwnershipPage search={ownership.useSearch()} />;
  },
});

const taxes = createRoute({
  getParentRoute: () => root,
  path: TAX_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Taxes() {
    return <TaxPage search={taxes.useSearch()} />;
  },
});

const where = createRoute({
  getParentRoute: () => root,
  path: WHERE_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Where() {
    return <WherePage search={where.useSearch()} />;
  },
});

const earnings = createRoute({
  getParentRoute: () => root,
  path: EARNINGS_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Earnings() {
    return <EarningsPage search={earnings.useSearch()} />;
  },
});

const economy = createRoute({
  getParentRoute: () => root,
  path: ECONOMY_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Economy() {
    return <EconomyPage search={economy.useSearch()} />;
  },
});

const rent = createRoute({
  getParentRoute: () => root,
  path: RENT_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Rent() {
    return <RentPage search={rent.useSearch()} />;
  },
});

const registrations = createRoute({
  getParentRoute: () => root,
  path: REGISTRATIONS_REPORT_PAGE,
  validateSearch: validateGroupsSearch,
  component: function Registrations() {
    return <RegistrationsPage search={registrations.useSearch()} />;
  },
});

const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: '/', component: Home }),
  // One route with or without a type, so changing tables keeps the explorer's filters and map.
  createRoute({ getParentRoute: () => root, path: '/explore/{-$type}', component: Explorer }),
  createRoute({ getParentRoute: () => root, path: '/about', component: About }),
  createRoute({ getParentRoute: () => root, path: METHODS.booking.page, component: () => <MethodPage method="booking" /> }),
  createRoute({ getParentRoute: () => root, path: METHODS.ads.page, component: () => <MethodPage method="ads" /> }),
  createRoute({ getParentRoute: () => root, path: METHODS.prices.page, component: () => <MethodPage method="prices" /> }),
  createRoute({ getParentRoute: () => root, path: METHODS.coverage.page, component: () => <MethodPage method="coverage" /> }),
  createRoute({ getParentRoute: () => root, path: '/admin/linkage', component: Linkage }),
  housing,
  ownership,
  taxes,
  where,
  owners,
  earnings,
  economy,
  exampleRules,
  incentive,
  rent,
  registrations,
  ...['/admin', '/linkage'].map((path) =>
    createRoute({
      getParentRoute: () => root,
      path,
      beforeLoad: () => {
        throw redirect({ to: '/admin/linkage' });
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
