FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.10.7 /uv /bin/uv
ENV PYTHONUNBUFFERED=1 PATH="/app/.venv/bin:$PATH"
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
RUN useradd --system --create-home sportiva
COPY app ./app
USER sportiva
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
