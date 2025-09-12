# Microservices Order Processing System

A demonstration of microservices architecture using **TypeScript (Node.js)** and **Python** with **RabbitMQ** for inter-service communication.

## 🏗️ Architecture Overview

This project demonstrates a complete microservices ecosystem with:

- **Order Service** (TypeScript/Node.js) - Handles order creation and management with CLI interface
- **Inventory Service** (Python) - Manages inventory and processes order fulfillment
- **Message Broker** (RabbitMQ) - Enables asynchronous communication between services
- **Event-Driven Architecture** - Services communicate through events and messages

```
┌─────────────────┐    ┌──────────────┐    ┌─────────────────────┐
│                 │    │              │    │                     │
│   Order Service │───▶│   RabbitMQ   │───▶│  Inventory Service  │
│   (TypeScript)  │    │   Message    │    │     (Python)        │
│                 │◀───│    Broker    │◀───│                     │
└─────────────────┘    └──────────────┘    └─────────────────────┘
         │                                               │
         ▼                                               ▼
┌─────────────────┐                           ┌─────────────────────┐
│   Order CLI     │                           │  Inventory Database │
│   Interface     │                           │   (JSON Storage)    │
└─────────────────┘                           └─────────────────────┘
```

## 🚀 Quick Start

### Prerequisites

- **Docker** and **Docker Compose** installed
- **Node.js 18+** (for local development)
- **Python 3.11+** (for local development)
- **Git**

### 1. Start the Complete System

```bash
# Clone and navigate to project
git clone <repository-url>
cd sample-project

# Start all services with Docker Compose
docker-compose up -d

# Check service status
docker-compose ps
```

### 2. Use the CLI Interface

```bash
# Install Order Service dependencies
cd order-service
npm install

# Create your first order
npm run cli order create --product "Laptop" --quantity 2

# Check order status
npm run cli order status --order-id <ORDER_ID>

# List all orders
npm run cli order list

# View product catalog
npm run cli products
```

### 3. Monitor the System

- **RabbitMQ Management UI**: http://localhost:15672 (admin/admin123)
- **Order Service API**: http://localhost:3001/health
- **System Dashboard**: http://localhost:8080

## 📋 Detailed Setup

### Option 1: Docker Setup (Recommended)

```bash
# Build and start all services
docker-compose up --build -d

# View logs
docker-compose logs -f order-service
docker-compose logs -f inventory-service

# Stop all services
docker-compose down

# Clean up volumes (removes data)
docker-compose down -v
```

### Option 2: Local Development Setup

#### Start RabbitMQ
```bash
docker run -d --name rabbitmq-dev \
  -p 5672:5672 \
  -p 15672:15672 \
  -e RABBITMQ_DEFAULT_USER=admin \
  -e RABBITMQ_DEFAULT_PASS=admin123 \
  rabbitmq:3.12-management-alpine
```

#### Setup Order Service
```bash
cd order-service

# Install dependencies
npm install

# Start API server
npm run dev

# Or use CLI directly
npm run cli order create --product "Laptop" --quantity 1
```

#### Setup Inventory Service
```bash
cd inventory-service

# Create virtual environment
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Start service
python src/main.py --start-service

# Or check inventory
python src/main.py --show-inventory
```

## 🔧 CLI Commands

### Order Management

```bash
# Create new order
npm run cli order create \
  --product "Laptop" \
  --quantity 2 \
  --customer "john@example.com" \
  --notes "Urgent order"

# Check specific order
npm run cli order status --order-id <ORDER_ID>

# List all orders
npm run cli order list

# Show available products
npm run cli products
```

### Inventory Management

```bash
cd inventory-service

# Show all inventory
python src/main.py --show-inventory

# Check specific product stock
python src/main.py --check-stock "Laptop"

# Start inventory service
python src/main.py --start-service
```

## 🌐 API Endpoints

### Order Service (Port 3001)

- **GET** `/health` - Health check
- **GET** `/api/products` - List available products
- **GET** `/api/orders` - List all orders
- **GET** `/api/orders/:id` - Get specific order
- **POST** `/api/orders` - Create new order

#### Create Order Example:
```bash
curl -X POST http://localhost:3001/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "productName": "Laptop",
    "quantity": 1,
    "customerId": "customer123",
    "notes": "Express delivery"
  }'
```

## 📊 System Monitoring

### RabbitMQ Management
- **URL**: http://localhost:15672
- **Username**: admin
- **Password**: admin123

Monitor message queues, exchanges, and connections.

### Service Health Checks

```bash
# Check Order Service
curl http://localhost:3001/health

# Check all services
docker-compose ps
```

### Log Monitoring

```bash
# Follow all logs
docker-compose logs -f

# Specific service logs
docker-compose logs -f order-service
docker-compose logs -f inventory-service
docker-compose logs -f rabbitmq
```

## 🔄 Message Flow

1. **Order Creation**: User creates order via CLI
2. **Order Event**: Order service publishes `order.created` event
3. **Inventory Processing**: Inventory service receives event and checks stock
4. **Stock Update**: If available, stock is reserved and reduced
5. **Status Update**: Inventory service publishes order status update
6. **Confirmation**: Order service receives status and updates order

### Message Types

**Order Created Event**:
```json
{
  "orderId": "uuid",
  "productName": "Laptop",
  "quantity": 2,
  "timestamp": "2023-12-01T10:00:00Z"
}
```

**Order Status Update**:
```json
{
  "orderId": "uuid",
  "status": "fulfilled",
  "message": "Successfully fulfilled 2x Laptop",
  "timestamp": "2023-12-01T10:00:05Z"
}
```

## 📁 Project Structure

```
sample-project/
├── order-service/           # TypeScript service
│   ├── src/
│   │   ├── cli.ts          # CLI interface
│   │   ├── api.ts          # REST API server
│   │   ├── messaging.ts    # RabbitMQ integration
│   │   └── models.ts       # Data models
│   ├── package.json
│   ├── tsconfig.json
│   └── Dockerfile
├── inventory-service/       # Python service
│   ├── src/
│   │   └── main.py         # Main service file
│   ├── requirements.txt
│   └── Dockerfile
├── docker-compose.yml       # System orchestration
└── README.md               # This file
```

## 🛠️ Development

### Adding New Products

Edit the `DEFAULT_PRODUCTS` array in `order-service/src/models.ts` and update the inventory in `inventory-service/src/main.py`.

### Extending Services

1. **Order Service**: Add new CLI commands in `cli.ts`
2. **Inventory Service**: Add new functions in `main.py`
3. **New Services**: Create new directories and update `docker-compose.yml`

### Testing

```bash
# Order Service tests
cd order-service
npm test

# Inventory Service tests
cd inventory-service
pytest
```

## 🐛 Troubleshooting

### Common Issues

**Services won't start**:
```bash
# Check if ports are available
netstat -tulpn | grep -E ':(3001|5672|15672)'

# Restart services
docker-compose restart
```

**RabbitMQ connection failed**:
```bash
# Check RabbitMQ status
docker-compose logs rabbitmq

# Wait for RabbitMQ to be ready
docker-compose up -d rabbitmq
sleep 30
docker-compose up -d order-service inventory-service
```

**Order not processed**:
```bash
# Check inventory service logs
docker-compose logs inventory-service

# Check RabbitMQ queues
# Visit http://localhost:15672 and check queues tab
```

**CLI commands not working**:
```bash
# Rebuild Order Service
cd order-service
npm run build

# Check if database directory exists
ls -la data/
```

### Reset System

```bash
# Stop and remove all containers, networks, and volumes
docker-compose down -v

# Remove built images
docker-compose down --rmi all

# Start fresh
docker-compose up --build -d
```

## 📈 Scaling and Production

### Horizontal Scaling

```yaml
# In docker-compose.yml
order-service:
  # ... existing config
  deploy:
    replicas: 3

inventory-service:
  # ... existing config  
  deploy:
    replicas: 2
```

### Production Considerations

- **Database**: Replace JSON storage with PostgreSQL/MongoDB
- **Security**: Add authentication, API keys, HTTPS
- **Monitoring**: Add Prometheus, Grafana, ELK stack
- **Load Balancing**: Add Nginx/HAProxy
- **Health Checks**: Implement comprehensive health endpoints
- **Error Handling**: Add circuit breakers, retry logic

## 🤝 Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open Pull Request

## 📄 License

This project is open source and available under the [MIT License](LICENSE).

## 🎯 Learning Objectives

This project demonstrates:

- ✅ **Service Separation**: Independent, loosely-coupled services
- ✅ **Async Communication**: Event-driven architecture with message queues
- ✅ **Polyglot Architecture**: Multiple programming languages
- ✅ **Containerization**: Docker and Docker Compose
- ✅ **API Design**: RESTful APIs and CLI interfaces
- ✅ **Data Management**: Service-specific data storage
- ✅ **Error Handling**: Graceful failure and recovery
- ✅ **Observability**: Logging, monitoring, and health checks

---

**Made with ❤️ for learning microservices architecture**