FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS build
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

FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS runtime
ENV NODE_ENV=production
WORKDIR /opt/envdoctor
COPY --from=deps /opt/envdoctor/node_modules/ node_modules/
COPY --from=build /opt/envdoctor/dist/ dist/
COPY package.json LICENSE ./
WORKDIR /project
USER node
ENTRYPOINT ["node", "/opt/envdoctor/dist/cli/src/index.js"]
CMD ["scan"]
