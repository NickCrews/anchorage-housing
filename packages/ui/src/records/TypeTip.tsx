import type { FC, ReactNode } from 'react';
import { InfoTip } from '../components/InfoTip';
import { TypeIcon } from './Badge';
import { DEFINITIONS } from './definitions';
import { RECORDS, type RecordType } from './types';

const Part: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="mt-2.5">
    <h4 className="font-semibold">{title}</h4>
    <ul className="mt-0.5 space-y-0.5">{children}</ul>
  </section>
);

const Item: FC<{ mark: string; tone: string; children: ReactNode }> = ({ mark, tone, children }) => (
  <li className="flex gap-1.5">
    <span className={`w-3.5 shrink-0 text-center font-semibold ${tone}`} aria-hidden>
      {mark}
    </span>
    <span>{children}</span>
  </li>
);

/** An "i" that defines a record type: what one is, what it isn't, and how it connects to the others. */
export const TypeTip: FC<{ type: RecordType }> = ({ type }) => {
  const { title } = RECORDS[type];
  const { about, examples, counterexamples, related, caution } = DEFINITIONS[type];
  return (
    <InfoTip label={title} wide>
      <p>{about}</p>
      <div className="gap-x-5 sm:grid sm:grid-cols-2">
        <Part title="Examples">
          {examples.map((text) => (
            <Item key={text} mark="✓" tone="text-emerald-700">
              {text}
            </Item>
          ))}
        </Part>
        <Part title="Not the same as">
          {counterexamples.map((text) => (
            <Item key={text} mark="✕" tone="text-red-700">
              {text}
            </Item>
          ))}
        </Part>
      </div>
      <Part title="How it connects">
        {related.map((r) => (
          <li key={r.type} className="flex gap-1.5">
            <TypeIcon type={r.type} className="mt-[3px] h-3.5 w-3.5" />
            <span>
              <b className="font-semibold">{RECORDS[r.type].title}</b> {r.text}
            </span>
          </li>
        ))}
      </Part>
      <p className="text-muted-foreground mt-2.5 border-t pt-2">
        <b className="font-semibold">Keep in mind:</b> {caution}
      </p>
    </InfoTip>
  );
};
