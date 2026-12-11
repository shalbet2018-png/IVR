FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV PORT=8080 DATA_DIR=/var/data
EXPOSE 8080
CMD ["node", "src/index.js"]
