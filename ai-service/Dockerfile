FROM python:3.12-slim

# OpenMP runtime wajib untuk XGBoost di Linux slim image
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Non-root user sesuai standar keamanan Hugging Face Spaces
RUN useradd -m -u 1000 user
USER user

ENV HOME=/home/user \
    PATH="/home/user/.local/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    TZ=Asia/Jakarta \
    PORT=7860 \
    CORS_ORIGIN=* \
    MODEL_PATH=models/firaza_stock_risk_h3_xgboost.joblib

WORKDIR /app

COPY --chown=user:user requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY --chown=user:user app ./app
COPY --chown=user:user models ./models

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
