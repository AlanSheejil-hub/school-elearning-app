FROM python:3.12-slim
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-tam \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
ARG COACH_VOICE_URL=https://huggingface.co/rhasspy/piper-voices/resolve/b955d4c0b44d917ff51af8cd5710545f874ccc54/en/en_US/john/medium
ADD ${COACH_VOICE_URL}/en_US-john-medium.onnx /opt/coach-voice/en_US-john-medium.onnx
ADD ${COACH_VOICE_URL}/en_US-john-medium.onnx.json /opt/coach-voice/en_US-john-medium.onnx.json
ADD ${COACH_VOICE_URL}/MODEL_CARD /opt/coach-voice/MODEL_CARD
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
