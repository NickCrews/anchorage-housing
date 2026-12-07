# `@anchorage-housing/facebook-parser`

Reads what a Facebook housing post offers: whether it is about housing,
the **offer kind** (`for_rent`, `room_for_rent`, `for_sale`,
`wanted_to_rent`, `wanted_to_buy`), the **building kind**, bedrooms,
bathrooms, square feet, every dollar amount and what it is for, a street
address, the place it names, and whether it is furnished or includes
utilities. Each value comes with the span of text it was read from and the
parser's confidence.

Offer and asking price are defined in [TERMINOLOGY.md](TERMINOLOGY.md).

Each post records the parser that read it, named with its version
(`rules@2`, `rules+clef-flash@1.2.0.6`), in `facebook_posts.parser`. A value
the post does not give is NULL, never a guess.

Everything but `cache.ts` and `mlxClairic.ts` runs in the browser too.

- `types.ts`: `ParsedPost`, `ParsedOffer`, the `Parser` interface (a batch
  of posts in, results in the same order out), and `postText`, the text a
  parser reads for a post.
- `rules.ts`: the rules parser: regular expressions and keyword lists.
  Offline, instant, at most one offer per post, fixed confidences.
- `systemOne.ts`: the System One parser over Cloudflare's open-weights
  decision models. Every post is parsed by rules first; **Clef** replaces
  the housing probability and offer kind with its own, and **Clairic**
  replaces each field it answers with confidence at least `minConfidence`.
  A post a model fails on keeps the rules answer. Clients: `clefHttpClient`
  (any `/v1/systemone` endpoint), `workersAiClient` (Cloudflare Workers AI;
  untested against the live API).
- `mlxClairic.ts`: Clairic-Flash in-process through
  [`@mlx-node/lm`](https://www.npmjs.com/package/@mlx-node/lm), on Apple
  Silicon.
- `cache.ts`: results on disk, one JSON-lines file per parser and version,
  keyed by text key, so an import parses only new text.

## Running the models locally

Clef-Flash through llama.cpp's `llama-server`, which serves `/v1/systemone`
(about 3 s a post on an M1 Max):

```sh
llama-server -hf ggml-org/Clef-Flash-GGUF --port 8931 -c 16384 -b 8192 -ub 8192
```

The batch sizes matter: at the default 512, any post longer than about 500
tokens fails.

Clairic-Flash through mlx-node (about 15 s a post). Cloudflare's own
runtime needs an NVIDIA GPU, so this uses a 4-bit GGUF made for mlx-node,
plus the tokenizer files from Cloudflare's release:

```sh
mkdir -p ~/.mlx-node/models/clairic-flash-gguf && cd ~/.mlx-node/models/clairic-flash-gguf
hf download Brooooooklyn/Clairic-Flash-GGUF Clairic-Flash-UD-Q4_K_XL.gguf mmproj-BF16.gguf clair_head.safetensors clair_head_config.json preprocessor_config.json --local-dir .
hf download Cloudflare/clairic-flash tokenizer.json tokenizer_config.json chat_template.jinja --local-dir .
```

Do not add Cloudflare's `config.json`: with it, mlx-node looks for
safetensors weights instead of the GGUF.

Then `pnpm scrape facebook --parser local` (Clef only) or
`--parser local --clairic`.

## What the models do and don't do here

On a 30-post sample, Clef-Flash fixed the rules parser's offer kind where
an advertisement used words a seeker would ("Looking for space?"), and
agreed with it elsewhere. Clairic-Flash read bedrooms, rent, deposit and
building kind well, but with `@mlx-node/lm` 0.0.30 and the 4-bit weights a
request for several fields often fails ("rejected by grammar") where the
same fields one at a time succeed. `clairicMlxClient` splits a failing
request in halves down to single fields. Asking for the offers as a list
of objects returned no items, so the fields are flat, one offer per post.

## Tests

`pnpm --filter @anchorage-housing/facebook-parser test`: the rules on
synthetic posts, the System One merge with recorded-shape answers from
fake clients, and the cache.
