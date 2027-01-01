FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /worker
COPY pyproject.toml ./
COPY src/sfi_collectors/*.py ./src/sfi_collectors/
COPY tests/test_auto_refresh.py ./tests/test_auto_refresh.py
RUN python -m pip install --no-cache-dir . && python -m sfi_collectors.auto_refresh --help && python -m unittest discover -s tests
COPY railway_worker.py ./
RUN python -m py_compile railway_worker.py
CMD ["python", "railway_worker.py"]
