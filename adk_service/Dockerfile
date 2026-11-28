
FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PORT=8080

WORKDIR /app

# Install Python ADK dependencies
COPY adk_service/requirements.txt ./adk_service/requirements.txt
RUN pip install --no-cache-dir -r adk_service/requirements.txt

# Copy the ADK application
COPY adk_service/ ./adk_service/

# The Python agent requires the shared BE-08 schema
COPY server/schemas/analysis.schema.json ./server/schemas/analysis.schema.json

# Run without root privileges
RUN useradd --create-home --uid 10001 appuser
USER appuser

EXPOSE 8080

CMD ["sh", "-c", "exec uvicorn adk_service.service:app --host 0.0.0.0 --port ${PORT:-8080} --no-access-log"]
