/**
 * Clairic-Flash in-process through `@mlx-node/lm`, on Apple Silicon. Node
 * only: the browser reaches a model through `clefHttpClient` or
 * `workersAiClient` instead.
 *
 * The model is loaded on first use and serves one request at a time.
 *
 * With `@mlx-node/lm` 0.0.30 and the 4-bit GGUF, a request for several
 * fields often fails with "rejected by grammar" when the same fields one at
 * a time succeed. On that error the request is split in half and each half
 * retried, down to single fields; a single field that still fails is left
 * out of the answer, so the rules value stands for it.
 */

import type { ClairicAnswer, ClairicClient, ClairicResponse } from './systemOne.ts';

/** Where the package README's download steps put the weights. */
export const DEFAULT_CLAIRIC_PATH = `${process.env.HOME}/.mlx-node/models/clairic-flash-gguf/Clairic-Flash-UD-Q4_K_XL.gguf`;

type Request = Parameters<ClairicClient['extract']>[0];

export function clairicMlxClient(modelPath = DEFAULT_CLAIRIC_PATH): ClairicClient {
  let model: Promise<{ extractRaw(request: string): Promise<unknown> }> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const once = (request: Request): Promise<ClairicResponse> => {
    model ??= import('@mlx-node/lm').then(({ ClairicModel }) => ClairicModel.load(modelPath));
    const run = queue.then(async () => (await model!).extractRaw(JSON.stringify(request)) as Promise<ClairicResponse>);
    queue = run.catch(() => undefined);
    return run;
  };

  const splitting = async (request: Request): Promise<ClairicResponse> => {
    try {
      return await once(request);
    } catch (err) {
      const names = Object.keys(request.fields);
      if (!/rejected by grammar/.test(String(err))) throw err;
      if (names.length === 1) return { answers: {} };
      const half = Math.ceil(names.length / 2);
      const answers: Record<string, ClairicAnswer> = {};
      for (const part of [names.slice(0, half), names.slice(half)]) {
        const fields = Object.fromEntries(part.map((name) => [name, request.fields[name]]));
        Object.assign(answers, (await splitting({ ...request, fields })).answers);
      }
      return { answers };
    }
  };

  return { name: 'clairic-flash-q4', extract: splitting };
}
