FROM node:22-slim
WORKDIR /app

# Install Python 3 + OpenCV system libraries for embedded OOH VisionLab backend
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Install VisionLab Python dependencies into an isolated venv
COPY visionlab-backend/requirements.txt ./visionlab-backend/requirements.txt
RUN python3 -m venv /opt/visionlab-venv \
    && /opt/visionlab-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/visionlab-venv/bin/pip install --no-cache-dir -r ./visionlab-backend/requirements.txt

# Install Node dependencies & build frontend
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=7860
ENV VISIONLAB_PORT=8001
ENV VISIONLAB_PYTHON=/opt/visionlab-venv/bin/python
EXPOSE 7860

CMD ["npm", "start"]
