/** Prints the site's estimate statements as JSON for `backtest.py`: [name, SQL] pairs. */
import {DEFAULT_ASSUMPTIONS} from '../src/assumptions.ts';
import {assumedStatements, ESTIMATE_STATEMENTS} from '../src/estimates.ts';
import {dwellingUseStatement} from '../src/use.ts';

const assumed = assumedStatements(DEFAULT_ASSUMPTIONS);
console.log(JSON.stringify([...ESTIMATE_STATEMENTS, ...assumed.map(s => [s.name, s.sql]), ['dwelling_use', dwellingUseStatement('booked')]]));
