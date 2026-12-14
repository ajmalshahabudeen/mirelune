FROM node:22-bookworm-slim AS js-runtime
FROM python:3.12-slim

COPY --from=js-runtime /usr/local/bin/node /usr/local/bin/node

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    API_PORT=38468

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ffmpeg \
    libpq5 \
    procps \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN printf "openssl_conf = openssl_init\n[openssl_init]\nssl_conf = ssl_sect\n[ssl_sect]\nsystem_default = system_default_sect\n[system_default_sect]\nGroups = X25519:P-256\n" > /tmp/ossl.cnf \
    && OPENSSL_CONF=/tmp/ossl.cnf pip install --default-timeout=60 --retries=5 --upgrade pip \
    && OPENSSL_CONF=/tmp/ossl.cnf pip install --default-timeout=60 --retries=5 -r requirements.txt \
    && rm -f /tmp/ossl.cnf

COPY app ./app

RUN mkdir -p /drives /storage

EXPOSE 38468

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "38468"]
