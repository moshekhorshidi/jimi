FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS build
WORKDIR /opt/envdoctor
COPY package*.json tsconfig.json ./
COPY packages/core/package.json packages/core/
COPY packages/cli/package.json packages/cli/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages/ packages/
RUN npm run build

FROM build AS test
COPY examples/service/ examples/service/
COPY tests/ tests/
USER node
CMD ["node", "--test", "tests/*.test.mjs"]

FROM build AS deps
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS runtime
ENV NODE_ENV=production
WORKDIR /opt/envdoctor
COPY --from=deps /opt/envdoctor/node_modules/ node_modules/
COPY --from=build /opt/envdoctor/dist/ dist/
COPY package.json LICENSE ./
WORKDIR /project
USER node
ENTRYPOINT ["node", "/opt/envdoctor/dist/cli/src/index.js"]
CMD ["scan"]
