FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

RUN useradd --create-home ingestion
USER ingestion

# -u : les messages du journal s'affichent tout de suite dans "docker compose logs"
CMD ["python", "-u", "-m", "app.main"]
