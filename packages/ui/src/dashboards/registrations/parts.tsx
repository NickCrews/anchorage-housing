import { PROBLEM_LABEL, PROBLEMS, title, type Problem } from '@anchorage-housing/registration-problems/problems';
import type { FC, ReactNode } from 'react';
import { RecordBadge, Tag } from '../../records/Badge';
import type { Column } from '../../records/types';

const PROBLEM: Column = { key: 'problem', label: 'To check', kind: 'tag', values: PROBLEMS.map((p) => p.key), names: PROBLEM_LABEL, help: 'What does not line up.' };

export const ProblemTag: FC<{ problem: Problem }> = ({ problem }) => <Tag column={PROBLEM} value={problem} />;

/** A link to another site. */
export const Out: FC<{ href: string | null; children: ReactNode }> = ({ href, children }) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">
      {children}
    </a>
  ) : (
    <>{children}</>
  );

/** The listing's record here, and its page on Airbnb. */
export const ListingLink: FC<{ id: string; name: string | null; url: string | null }> = ({ id, name, url }) => (
  <span className="inline-flex max-w-full flex-wrap items-center gap-x-2">
    <RecordBadge type="listing" id={id} label={title(name) || id} />
    <Out href={url}>Airbnb</Out>
  </span>
);

export const HostLink: FC<{ id: string | null; name: string | null }> = ({ id, name }) =>
  id ? <RecordBadge type="host" id={id} label={title(name) || id} /> : <span className="text-muted-foreground">{title(name) || 'unknown'}</span>;

/** The registration's record here, and the Muni's page for its license. */
export const RegistrationLink: FC<{ id: string; url: string | null }> = ({ id, url }) => (
  <span className="inline-flex max-w-full flex-wrap items-center gap-x-2">
    <RecordBadge type="registration" id={id} />
    {url && <Out href={url}>License</Out>}
  </span>
);
