/**
 * The database file, kept in the browser's Cache Storage between visits.
 *
 * A visit with a kept copy opens it at once, without waiting for the network,
 * and asks the server whether the file has changed. A changed file is
 * downloaded behind the page and used from the next load. A copy older than
 * `MAX_AGE` is not used, so nobody reads data more than a few days old. Nor is
 * one kept by a site built for other migrations, which may lack a table or
 * view this one reads.
 */

const CACHE = 'anchorage-housing-database';
const ETAG = 'x-database-etag';
const SAVED_AT = 'x-database-saved-at';
const SCHEMA = 'x-database-schema';
const MAX_AGE = 3 * 86_400_000;

export interface DatabaseFile {
  bytes: Uint8Array;
  /** The server's tag for this version of the file, when it gives one. */
  etag: string | null;
  /** Whether the bytes came from the kept copy. */
  kept: boolean;
  /** For a kept copy: resolves to true once a newer file has been downloaded and kept. */
  newer: Promise<boolean>;
}

type Progress = (share: number, mb: number) => void;

/** Null where Cache Storage is unavailable, such as some private windows. */
const openCache = async (): Promise<Cache | null> => {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
};

/** A cache or proxy may mark the same file's tag weak. */
const tagOf = (response: Response) => response.headers.get('ETag')?.replace(/^W\//, '') ?? null;

async function download(url: string, onProgress?: Progress): Promise<{ bytes: Uint8Array; etag: string | null }> {
  // Kept in Cache Storage, so a second copy in the HTTP cache would be waste.
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Could not fetch ${url} (${response.status}).`);
  return { bytes: await readBytes(response, onProgress), etag: tagOf(response) };
}

/** Reads `response` whole, reporting the share read when the server gives a size. */
async function readBytes(response: Response, onProgress?: Progress): Promise<Uint8Array> {
  const size = Number(response.headers.get('Content-Length'));
  if (!size || !response.body) return new Uint8Array(await response.arrayBuffer());
  const bytes = new Uint8Array(size);
  const reader = response.body.getReader();
  let read = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    // A compressed response is longer than its Content-Length.
    if (read + chunk.value.length > size) {
      const rest: Uint8Array[] = [bytes.slice(0, read), chunk.value];
      for (let more = await reader.read(); !more.done; more = await reader.read()) rest.push(more.value);
      return new Uint8Array(await new Blob(rest as BlobPart[]).arrayBuffer());
    }
    bytes.set(chunk.value, read);
    read += chunk.value.length;
    onProgress?.(read / size, size / 1e6);
  }
  if (read < size) throw new Error(`The database download stopped at ${read} of ${size} bytes.`);
  return bytes;
}

/** Keeps a copy for the next visit. A browser short of space refuses, and the next visit downloads again. */
async function keep(url: string, bytes: Uint8Array, etag: string | null): Promise<boolean> {
  if (!etag) return false;
  // Made before anything is awaited: it copies the bytes, and DuckDB empties the caller's buffer when it takes it.
  const copy = new Response(bytes as BodyInit, { headers: { [ETAG]: etag, [SAVED_AT]: String(Date.now()), [SCHEMA]: __DATABASE_SCHEMA__ } });
  try {
    await (await caches.open(CACHE)).put(url, copy);
    return true;
  } catch {
    return false;
  }
}

/** Downloads the file if the server's differs from the kept one. */
async function refresh(url: string, etag: string | null): Promise<boolean> {
  try {
    const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    const current = tagOf(head);
    if (!head.ok || !current || current === etag) return false;
    const file = await download(url);
    return await keep(url, file.bytes, file.etag);
  } catch {
    // Offline: the kept copy serves this visit.
    return false;
  }
}

const usable = (response: Response | undefined): response is Response =>
  response !== undefined && response.headers.get(SCHEMA) === __DATABASE_SCHEMA__ && Date.now() - Number(response.headers.get(SAVED_AT)) < MAX_AGE;

export async function openDatabaseFile(url: string, onProgress: Progress): Promise<DatabaseFile> {
  const cache = await openCache();
  const copy = await cache?.match(url);
  if (usable(copy)) {
    const bytes = new Uint8Array(await copy.arrayBuffer());
    const etag = copy.headers.get(ETAG);
    return { bytes, etag, kept: true, newer: refresh(url, etag) };
  }
  const { bytes, etag } = await download(url, onProgress);
  void keep(url, bytes, etag);
  return { bytes, etag, kept: false, newer: Promise.resolve(false) };
}

export async function hasDatabaseFile(url: string): Promise<boolean> {
  return usable(await (await openCache())?.match(url));
}

/** Drops the kept copy, so the next load downloads the file. */
export const forgetDatabaseFile = async (): Promise<void> => {
  await caches.delete(CACHE).catch(() => false);
};
