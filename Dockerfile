FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV TRUST_PROXY=0
ENV FORWARDED_ALLOW_IPS=127.0.0.1
CMD ["sh","-c","python -m backend.manage migrate && python -m backend.manage seed && uvicorn backend.app:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips=${FORWARDED_ALLOW_IPS}"]
