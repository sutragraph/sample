# Multi-stage build for Python application
FROM python:3.11-slim as builder

# Set working directory
WORKDIR /app

# Install system dependencies needed for building
RUN apt-get update && apt-get install -y \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements file
COPY requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir --user -r requirements.txt

# Production stage
FROM python:3.11-slim as production

# Install dumb-init for proper signal handling
RUN apt-get update && apt-get install -y \
    dumb-init \
    && rm -rf /var/lib/apt/lists/*

# Create app user
RUN groupadd -r inventory && useradd -r -g inventory inventoryapp

# Set working directory
WORKDIR /app

# Copy Python dependencies from builder stage
COPY --from=builder /root/.local /home/inventoryapp/.local

# Copy source code
COPY src/ ./src/

# Create data directory for JSON database
RUN mkdir -p /app/data && chown -R inventoryapp:inventory /app/data

# Change ownership of the app directory
RUN chown -R inventoryapp:inventory /app

# Make sure scripts are executable
RUN chmod +x src/main.py

# Switch to non-root user
USER inventoryapp

# Make sure the local bin is in PATH
ENV PATH=/home/inventoryapp/.local/bin:$PATH

# Set Python path
ENV PYTHONPATH=/app/src

# Expose port (for future web interface)
EXPOSE 8000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD python src/main.py --show-inventory > /dev/null 2>&1 || exit 1

# Set environment variables
ENV PYTHONUNBUFFERED=1
ENV RABBITMQ_URL=amqp://rabbitmq:5672

# Use dumb-init to handle signals properly
ENTRYPOINT ["dumb-init", "--"]

# Start the application
CMD ["python", "src/main.py", "--start-service"]
