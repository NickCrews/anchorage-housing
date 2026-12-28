import { int } from '../../format';

export const adCount = (n: number) => `${int(n)} ${n === 1 ? 'ad' : 'ads'}`;

/** How far a rent is from the usual one. */
export const difference = (relative: number) => {
  const percent = Math.round(100 * (relative - 1));
  return percent === 0 ? 'The same' : `${Math.abs(percent)}% ${percent > 0 ? 'more' : 'less'}`;
};
