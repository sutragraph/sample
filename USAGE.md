# 🚀 Microservices System Usage Guide

This guide shows you how to use the Order Processing microservices system step-by-step.

## 🏃‍♂️ Quick Start (No Docker Required)

### 1. Setup Order Service
```bash
cd order-service
npm install
npm run build
```

### 2. Setup Inventory Service
```bash
cd inventory-service
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install pika
```

### 3. Test the CLI Interface
```bash
# View available products
cd order-service
npm run cli products

# Create your first order
npm run cli order create --product "Laptop" --quantity 2

# Check order status (use the Order ID from previous command)
npm run cli order status --order-id <ORDER_ID>

# List all orders
npm run cli order list
```

### 4. Test the Inventory Service
```bash
# View all inventory
cd inventory-service
source venv/bin/activate
python src/main.py --show-inventory

# Check specific product stock
python src/main.py --check-stock "Laptop"
```

## 🔧 CLI Commands Reference

### Order Management
```bash
# Show all available products with prices
npm run cli products

# Create a new order
npm run cli order create --product "Laptop" --quantity 2 [--customer "john@example.com"] [--notes "Urgent"]

# Check order status
npm run cli order status --order-id 12345-abcd-ef67

# List all orders
npm run cli order list

# Show help
npm run cli --help
```

### Available Products
- **Laptop** - $999.99
- **Mouse** - $29.99  
- **Keyboard** - $79.99
- **Monitor** - $299.99
- **Headphones** - $149.99

## 🌐 REST API Endpoints

### Start the API Server
```bash
cd order-service
npm start
# Server runs on http://localhost:3001
```

### API Endpoints

| Method | Endpoint | Description | Example |
|--------|----------|-------------|---------|
| `GET` | `/health` | Health check | `curl http://localhost:3001/health` |
| `GET` | `/api/products` | List products | `curl http://localhost:3001/api/products` |
| `GET` | `/api/orders` | List all orders | `curl http://localhost:3001/api/orders` |
| `GET` | `/api/orders/:id` | Get specific order | `curl http://localhost:3001/api/orders/12345` |
| `POST` | `/api/orders` | Create new order | See example below |

### Create Order via API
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

## 🐳 Full Docker Setup (Recommended for Production)

### Prerequisites
- Docker and Docker Compose installed

### 1. Build and Start All Services
```bash
# Start the complete system
docker compose up -d

# Check service status  
docker compose ps

# View logs
docker compose logs -f
```

### 2. Access Services
- **Order Service API**: http://localhost:3001
- **RabbitMQ Management**: http://localhost:15672 (admin/admin123)
- **System Dashboard**: http://localhost:8080

### 3. Test with Full Messaging
```bash
# Orders will now be processed by inventory service automatically
cd order-service
npm install  # Install CLI dependencies locally
npm run cli order create --product "Laptop" --quantity 1

# Check order status - should show 'fulfilled' or 'failed'
npm run cli order status --order-id <ORDER_ID>
```

### 4. Stop Services
```bash
# Stop all services
docker compose down

# Stop and remove volumes (resets all data)
docker compose down -v
```

## 📊 System Monitoring

### Web Dashboard
Open http://localhost:8080 to view:
- System health status
- Order statistics  
- Recent orders table
- Service links

### RabbitMQ Management
Open http://localhost:15672 (admin/admin123) to monitor:
- Message queues
- Exchange bindings
- Connection status

### Log Monitoring
```bash
# View all service logs
docker compose logs -f

# View specific service logs
docker compose logs -f order-service
docker compose logs -f inventory-service
docker compose logs -f rabbitmq
```

## 🧪 Testing Scenarios

### Scenario 1: Successful Order
```bash
# 1. Check available inventory
cd inventory-service && source venv/bin/activate
python src/main.py --check-stock "Mouse"

# 2. Create order within stock limits
cd ../order-service
npm run cli order create --product "Mouse" --quantity 5

# 3. Verify order status
npm run cli order status --order-id <ORDER_ID>
```

### Scenario 2: Insufficient Stock
```bash
# 1. Try to order more than available
npm run cli order create --product "Monitor" --quantity 20

# 2. Check status (should be 'failed' with full Docker setup)
npm run cli order status --order-id <ORDER_ID>
```

### Scenario 3: API Testing
```bash
# Start the API server
npm start

# In another terminal, test endpoints
curl http://localhost:3001/api/products
curl http://localhost:3001/api/orders
```

## 🛠️ Development Commands

### Order Service (TypeScript)
```bash
cd order-service

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start development server
npm run dev

# Run CLI commands
npm run cli <command>

# Clean build artifacts
npm run clean
```

### Inventory Service (Python) 
```bash
cd inventory-service

# Activate virtual environment
source venv/bin/activate

# Run inventory service
python src/main.py --start-service

# Show inventory
python src/main.py --show-inventory

# Check specific stock
python src/main.py --check-stock "ProductName"
```

## 🐛 Troubleshooting

### Common Issues

#### "RabbitMQ connection failed"
```bash
# Without Docker: Expected behavior, services work independently
# With Docker: Check if RabbitMQ is running
docker compose logs rabbitmq
docker compose restart rabbitmq
```

#### "Port already in use"
```bash
# Check what's using the port
netstat -tulpn | grep 3001

# Kill the process or change port in docker-compose.yml
```

#### "Command not found: npm"
```bash
# Install Node.js
# Ubuntu/Debian: apt install nodejs npm
# MacOS: brew install node
# Or download from https://nodejs.org
```

#### "Command not found: python3"
```bash
# Install Python 3.11+
# Ubuntu/Debian: apt install python3 python3-venv python3-pip
# MacOS: brew install python
```

### Reset Everything
```bash
# Stop all services
docker compose down -v

# Clean up files
rm -rf order-service/node_modules order-service/dist order-service/data
rm -rf inventory-service/venv inventory-service/data

# Start fresh
./setup.sh
```

## 📈 Performance Tips

### Local Development
- Use `npm run dev` for hot reloading
- Run services individually for faster iteration
- Use CLI for quick testing

### Production
- Use Docker Compose for full system
- Monitor RabbitMQ queues for bottlenecks  
- Scale services using `docker compose up --scale inventory-service=3`

## 🔐 Security Notes

### Current Setup (Demo)
- No authentication required
- Default RabbitMQ credentials (admin/admin123)
- Services accept all connections

### Production Recommendations
- Add API authentication (JWT tokens)
- Use strong RabbitMQ credentials
- Enable HTTPS/TLS
- Add input validation
- Implement rate limiting

## 📚 Learning Objectives

This system demonstrates:
- ✅ **Microservices Architecture** - Independent, loosely coupled services
- ✅ **Event-Driven Communication** - Async messaging with RabbitMQ  
- ✅ **Polyglot Development** - TypeScript + Python services
- ✅ **CLI Interfaces** - User-friendly command-line tools
- ✅ **REST APIs** - HTTP-based service communication
- ✅ **Containerization** - Docker and Docker Compose
- ✅ **Data Persistence** - Service-specific data storage
- ✅ **Error Handling** - Graceful failure and recovery
- ✅ **Monitoring** - Health checks and logging

## 🎯 Next Steps

### Extend the System
1. Add user authentication
2. Implement order cancellation
3. Add product management APIs
4. Create email notifications  
5. Add payment processing
6. Implement order history

### Scale the System  
1. Add load balancers
2. Implement database clustering
3. Add Redis for caching
4. Use Kubernetes for orchestration
5. Add monitoring with Prometheus/Grafana

---

**Happy coding! 🚀**

For more help, check the [README.md](README.md) or open an issue.