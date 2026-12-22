/** How a tab or section link looks, in the site's header and above the tables. */
export const tabClass = (current: boolean) =>
  `whitespace-nowrap ${current ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'}`;
