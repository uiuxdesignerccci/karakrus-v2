FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl jq \
    && rm -rf /var/lib/apt/lists/*
COPY *.sh /scripts/
RUN chmod +x /scripts/*.sh
