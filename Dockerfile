FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund \
 && npm install -g --no-audit --no-fund clinic@latest

COPY src ./src

ENV APP_VERSION=v2 \
    NODE_OPTIONS=--max-old-space-size=1536 \
    ROUTES_URL=http://routes:3000 \
    PORT=4000

EXPOSE 4000

CMD ["sh", "-c", "node src/${APP_VERSION}.js"]
