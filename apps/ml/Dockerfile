FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY koine_ml ./koine_ml

ENV ML_PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn koine_ml.main:app --host 0.0.0.0 --port ${ML_PORT:-8000}"]
