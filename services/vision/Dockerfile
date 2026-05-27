FROM python:3.11-slim

# Cài hệ thống deps cho OpenCV (libgl1 thay thế libgl1-mesa-glx trên Debian 12+)
RUN apt-get update && apt-get install -y \
    libglib2.0-0 libsm6 libxrender1 libxext6 \
    libgl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Thư mục lưu model YOLOv8
RUN mkdir -p /app/models

EXPOSE 8003
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8003", "--workers", "1"]
