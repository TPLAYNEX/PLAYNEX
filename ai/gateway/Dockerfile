FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY app ./app
EXPOSE 8000
# Un solo proceso: las tareas de fondo (vectores, PDF, investigación) no se duplican.
# Atiende a muchos usuarios a la vez porque todo es asíncrono; Ollama reparte el trabajo.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
