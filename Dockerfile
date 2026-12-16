FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5095
ENV DATA_FILE=/data/store.json

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
RUN mkdir -p /data && chown -R node:node /app /data
USER node

EXPOSE 5095
VOLUME ["/data"]
CMD ["node", "src/server.js"]
