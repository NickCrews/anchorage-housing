/** Prints the site's estimate statements as JSON for `backtest.py`: [name, SQL] pairs, with `--stay-nights N` to change the assumption. */
import {parseArgs} from 'node:util';

import {DEFAULT_ASSUMPTIONS} from '../src/assumptions.ts';
import {assumedStatements, ESTIMATE_STATEMENTS} from '../src/estimates.ts';
import {dwellingUseStatement} from '../src/use.ts';

const {values} = parseArgs({options: {'stay-nights': {type: 'string'}}});
const stayNights = Number(values['stay-nights'] ?? DEFAULT_ASSUMPTIONS.stayNights);
const assumed = assumedStatements({...DEFAULT_ASSUMPTIONS, stayNights});
console.log(JSON.stringify([...ESTIMATE_STATEMENTS, ...assumed.map(s => [s.name, s.sql]), ['dwelling_use', dwellingUseStatement('booked')]]));
