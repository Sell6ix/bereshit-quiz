# ---- build ----
FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY server/package*.json server/
COPY client/package*.json client/
RUN npm ci --prefix server && npm ci --prefix client
COPY server ./server
COPY client ./client
RUN npm run build --prefix client \
 && npm run build --prefix server \
 && npm prune --omit=dev --prefix server

# ---- run ----
FROM node:22-alpine
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/node_modules ./server/node_modules
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/quizzes ./server/quizzes
COPY --from=build /app/client/dist/client/browser ./client/dist/client/browser
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/healthz || exit 1
CMD ["node", "server/dist/server/src/index.js"]
