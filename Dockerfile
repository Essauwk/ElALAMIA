# Stage 1: Build Admin Dashboard & Restaurant Portal
FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY website/Alalamia-Express_website/package.json website/Alalamia-Express_website/package-lock.json ./
COPY website/Alalamia-Express_website/admin-dashboard/package.json admin-dashboard/package.json
COPY website/Alalamia-Express_website/restaurant-dashboard/package.json restaurant-dashboard/package.json
RUN npm install --no-audit
COPY website/Alalamia-Express_website/ ./
RUN npm run build

# Stage 2: Lightweight Production Runtime (Backend + Static Dashboards + APK Download)
FROM node:24-bookworm-slim
WORKDIR /app
COPY website/Alalamia-Express_website/package.json website/Alalamia-Express_website/package-lock.json ./
COPY website/Alalamia-Express_website/admin-dashboard/package.json admin-dashboard/package.json
COPY website/Alalamia-Express_website/restaurant-dashboard/package.json restaurant-dashboard/package.json
RUN npm install --omit=dev --no-audit && mkdir -p /app/runtime /app/public && chown -R node:node /app/runtime /app/public
COPY website/Alalamia-Express_website/backend/ backend/
COPY website/Alalamia-Express_website/receipt-service/ receipt-service/
COPY website/Alalamia-Express_website/shared/ shared/
COPY --from=builder /app/admin-dashboard/dist admin-dashboard/dist
COPY --from=builder /app/restaurant-dashboard/dist restaurant-dashboard/dist
COPY --from=builder /app/public/ public/
ENV NODE_ENV=production ALALAMIA_DATA_DIR=/app/runtime ALALAMIA_BACKEND_BIND=0.0.0.0
USER node
EXPOSE 4170
HEALTHCHECK --interval=20s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4170)+'/api/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "backend/server.ts"]
