FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY backend ./backend
COPY database ./database
COPY frontend ./frontend
COPY scripts ./scripts
USER node
EXPOSE 3000
CMD ["node", "backend/src/server.js"]
