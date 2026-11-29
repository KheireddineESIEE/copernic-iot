FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

RUN useradd --create-home ingestion
USER ingestion

CMD ["python", "-u", "-m", "app.main"]
