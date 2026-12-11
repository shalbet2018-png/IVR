FROM node:22-bookworm-slim
# espeak-ng + ffmpeg make the voice prompts for SIP calls
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV PORT=8080 DATA_DIR=/var/data
EXPOSE 8080
CMD ["node", "src/index.js"]
