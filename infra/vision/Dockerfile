FROM python:3.11-slim-bookworm@sha256:a83ba18aef0f865b1a4a611c2cf460fe446f2795673bbb9fe43be570439e3b39 AS runtime
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /opt/vision
COPY requirements.txt runtime.lock ./
RUN pip install --no-cache-dir -c runtime.lock -r requirements.txt
COPY coin_vision ./coin_vision
COPY tests ./tests
RUN useradd --uid 10001 --create-home vision
USER vision
EXPOSE 8090
CMD ["uvicorn", "coin_vision.app:app", "--host", "0.0.0.0", "--port", "8090", "--no-access-log"]

FROM python:3.11-slim-bookworm@sha256:a83ba18aef0f865b1a4a611c2cf460fe446f2795673bbb9fe43be570439e3b39 AS training
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONPATH=/opt/yolox:/opt/vision
WORKDIR /opt/vision
RUN apt-get update && apt-get install -y --no-install-recommends git build-essential && rm -rf /var/lib/apt/lists/*
COPY requirements*.txt training.lock ./
RUN if [ "$(uname -m)" = "x86_64" ]; then pip install --no-cache-dir torch==2.5.1+cpu torchvision==0.20.1+cpu --index-url https://download.pytorch.org/whl/cpu; fi
RUN pip install --no-cache-dir -c training.lock -r requirements-training.txt
ARG YOLOX_REF=0.3.0
RUN git clone --depth 1 --branch "$YOLOX_REF" https://github.com/Megvii-BaseDetection/YOLOX.git /opt/yolox && test "$(git -C /opt/yolox rev-parse HEAD)" = "419778480ab6ec0590e5d3831b3afb3b46ab2aa3" && git -C /opt/yolox rev-parse HEAD > /opt/yolox-revision && rm -rf /opt/yolox/.git
COPY coin_vision ./coin_vision
COPY tools ./tools
COPY tests ./tests
RUN useradd --uid 10001 --create-home vision
USER vision
CMD ["python", "tools/train.py", "--help"]
