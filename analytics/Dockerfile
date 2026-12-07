# syntax=docker/dockerfile:1

FROM python:3.12-slim-bookworm

# System libraries required by opencv-python (no GUI is used at runtime).
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir uv

WORKDIR /app

# Install locked dependencies first for layer caching.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen

# Application code, the default region configuration, and the web frontend
# (index.html + static assets are served by src/main.py at runtime).
COPY src ./src
COPY config ./config
COPY frontend ./frontend

# Run static type checking during image build.
RUN uv run --no-sync mypy src

# Runtime mounts: models/, videos/ (input + output), demo/ (default connector clips), and data/ (SQLite).
RUN mkdir -p data videos/output models demo
VOLUME ["/app/data", "/app/models", "/app/videos", "/app/config"]

EXPOSE 5000

# Runtime configuration comes from environment variables; .env is never
# copied into the image. Override these at `docker run` as needed.
ENV VIDEO_PATH=/app/demo/cctv_restaurant_demo.mp4 \
    DEMO_VIDEOS_DIR=/app/demo \
    MODEL_PATH=/app/models/yolo11x-pose.pt \
    TABLE_MODEL_PATH=/app/models/yolo11x.onnx \
    DEVICE=auto \
    AUTO_START_CAMERAS=false \
    SHOW_DASHBOARD=true \
    DASHBOARD_WIDTH=240

CMD ["uv", "run", "--no-sync", "python", "src/main.py"]
