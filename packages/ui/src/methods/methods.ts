/** The methods that have a page of their own, under About. Any report can also open one in a dialog, over what the reader was looking at. */
export const METHODS = {
  booking: { page: '/about/booking', title: 'How we estimate bookings and earnings' },
  ads: { page: '/about/rent-ads', title: 'How we collect rental ads' },
  prices: { page: '/about/prices', title: 'How we estimate what a place rents or sells for' },
  coverage: { page: '/about/coverage', title: 'What our short-term rental data misses' },
} as const;

export type Method = keyof typeof METHODS;
