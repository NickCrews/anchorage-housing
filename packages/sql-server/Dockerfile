# Image for the Cloudflare Container that runs src/server.ts. Built by
# `wrangler deploy` in packages/worker with this directory as the context.
FROM node:24-slim

WORKDIR /app
ENV NODE_ENV=production

# The same version as package.json; npm, not pnpm, because the image holds
# this one package and not the workspace.
RUN npm install --no-save --omit=dev @duckdb/node-api@1.5.5-r.4

COPY src ./src

EXPOSE 8080
CMD ["node", "src/server.ts"]
