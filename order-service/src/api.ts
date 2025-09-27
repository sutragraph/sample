import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import { Mutex } from 'async-mutex';
import axios, { AxiosError } from 'axios';
import {
  Order,
  OrderStatus,
  OrderCreateRequest,
  OrderDatabase,
  OrderCreatedEvent,
  OrderStatusUpdateEvent,
  Product,
  loadProducts,
} from './models';
import { orderMessaging } from './messaging';

const app = express();
const PORT = process.env.PORT || 3001;
const DATA_SERVICE_URL =
  process.env.DATA_SERVICE_URL || 'http://localhost:3002';

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS middleware
app.use(
  cors({
    origin: ['http://localhost:8080', 'http://0.0.0.0:8080'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Origin',
      'X-Requested-With',
      'Content-Type',
      'Accept',
      'Authorization',
    ],
  })
);

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV !== 'test') {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  }
  next();
});

// Error handling middleware
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('API Error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: err.message,
  });
});

class OrderService {
  private dataServiceUrl: string;
  private products: Product[] = [];
  private orderCreationMutex = new Mutex();

  constructor(dataServiceUrl: string) {
    this.dataServiceUrl = dataServiceUrl;
  }

  async initialize(): Promise<void> {
    this.products = await loadProducts();
  }

  async initializeDatabase(): Promise<void> {
    // Database initialization now handled by data-service
    console.log('📁 Database operations delegated to data-service');
  }

  async loadDatabase(): Promise<OrderDatabase> {
    try {
      const response = await axios.get(`${this.dataServiceUrl}/orders`);
      const orders = response.data.orders.map((order: any) => ({
        ...order,
        createdAt: new Date(order.createdAt),
        updatedAt: new Date(order.updatedAt),
      }));

      if (orders.length > 0) {
        console.log(`📚 Loaded ${orders.length} orders from data service`);
      }

      return { orders, lastId: orders.length };
    } catch (error) {
      console.error('❌ Error loading orders from data service:', error);
      throw error;
    }
  }

  async saveDatabase(db: OrderDatabase): Promise<void> {
    // Note: Individual order operations are handled by data-service
    // This method is kept for compatibility but doesn't perform file operations
    console.log(`💾 Database state synchronized via data-service API`);
  }

  async createOrder(request: OrderCreateRequest): Promise<Order> {
    return await this.orderCreationMutex.runExclusive(async () => {
      const db = await this.loadDatabase();

    // Find product in catalog
    const product = this.products.find(
      (p) => p.name.toLowerCase() === request.productName.toLowerCase()
    );

    if (!product) {
      throw new Error(`Product "${request.productName}" not found in catalog`);
    }

    if (request.quantity <= 0) {
      throw new Error('Quantity must be positive');
    }

    const orderId = uuidv4();
    const quantity = request.quantity;
    const unitPrice = product.price;
    const totalPrice = Math.round(quantity * unitPrice * 100) / 100;

    const order: Order = {
      id: orderId,
      customerId: request.customerId,
      items: [
        {
          product: product,
          quantity: quantity,
          unitPrice: unitPrice,
          totalPrice: totalPrice,
        },
      ],
      totalAmount: totalPrice,
      status: OrderStatus.PENDING,
      createdAt: new Date(),
      updatedAt: new Date(),
      notes: request.notes,
    };

    try {
      const response = await axios.post(`${this.dataServiceUrl}/orders`, order);
      if (!response.data.success) {
        throw new Error('Failed to create order in data service');
      }
    } catch (error) {
      console.error('❌ Failed to save order to data service:', error);
      throw error;
    }

    // Publish order created event
    const event: OrderCreatedEvent = {
      orderId: order.id,
      productName: product.name,
      quantity: quantity,
      timestamp: new Date(),
    };

    try {
      await orderMessaging.publishOrderCreated(event);
    } catch (error) {
      console.error('⚠️ Failed to publish order created event:', error);
      // Don't fail the order creation if messaging fails
    }

    if (process.env.NODE_ENV !== 'test') {
      console.log(
        `✅ Order created: ${orderId} - ${quantity}x ${product.name}`
      );
    }
    return order;
    });
  }

  async getOrder(orderId: string): Promise<Order | null> {
    try {
      const response = await axios.get(
        `${this.dataServiceUrl}/orders/${orderId}`
      );
      if (response.data.success && response.data.order) {
        const order = response.data.order;
        return {
          ...order,
          createdAt: new Date(order.createdAt),
          updatedAt: new Date(order.updatedAt),
        };
      }
      return null;
    } catch (error) {
      const axiosError = error as any;
      if (
        axios.isAxiosError(axiosError) &&
        axiosError.response?.status === 404
      ) {
        return null;
      }
      console.error('❌ Error fetching order from data service:', error);
      throw error;
    }
  }

  async getAllOrders(): Promise<Order[]> {
    const db = await this.loadDatabase();
    return db.orders.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );
  }

  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    message?: string
  ): Promise<Order | null> {
    const db = await this.loadDatabase();
    const order = db.orders.find((o) => o.id === orderId);

    if (!order) {
      return null;
    }

    const oldStatus = order.status;
    console.log(`🔄 Updating order ${orderId} from ${oldStatus} to ${status}`);

    const freshDb = await this.loadDatabase();
    const freshOrder = freshDb.orders.find((o) => o.id === orderId);

    if (!freshOrder) {
      console.warn(`⚠️ Order ${orderId} not found after reload`);
      return null;
    }

    if (freshOrder.status !== oldStatus) {
      console.log(
        `🔀 Order ${orderId} status changed during processing: ${oldStatus} -> ${freshOrder.status}`
      );
    }

    try {
      const response = await axios.put(
        `${this.dataServiceUrl}/orders/${orderId}/status`,
        {
          status,
          message,
        }
      );

      if (!response.data.success) {
        throw new Error('Failed to update order status in data service');
      }

      order.status = status;
      order.updatedAt = new Date();
      if (message) {
        order.notes = (order.notes ? order.notes + '\n' : '') + message;
      }
    } catch (error) {
      console.error('❌ Failed to update order status in data service:', error);
      throw error;
    }

    if (process.env.NODE_ENV !== 'test') {
      console.log(`📝 Order ${orderId} status updated to: ${status}`);
    }

    return order;
  }

  getProductCatalog(): Product[] {
    return this.products;
  }
}

// Data service health check function
async function waitForDataService(
  maxAttempts: number = 10,
  intervalMs: number = 10000
): Promise<void> {
  console.log('🔍 Checking data service connection...');

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await axios.get(`${DATA_SERVICE_URL}/health`, {
        timeout: 5000,
      });
      if (response.status === 200) {
        console.log('✅ Data service is healthy');
        return;
      }
    } catch (error) {
      console.log(
        `⏳ Attempt ${attempt}/${maxAttempts}: Data service not ready, waiting ${
          intervalMs / 1000
        } seconds...`
      );

      if (attempt === maxAttempts) {
        console.error(
          '❌ Data service failed to become healthy after maximum attempts'
        );
        process.exit(1);
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}

// Initialize service
const orderService = new OrderService(DATA_SERVICE_URL);

// API Routes

// Health check
app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'order-service',
  });
});

// Get product catalog
app.get('/api/products', (req: Request, res: Response) => {
  res.json({
    products: orderService.getProductCatalog(),
  });
});

// Create new order
app.post('/api/orders', async (req: Request, res: Response) => {
  try {
    const { productName, quantity, customerId, notes } = req.body;

    if (!productName || quantity == null) {
      return res.status(400).json({
        error: 'Missing required fields: productName, quantity',
      });
    }

    const orderRequest: OrderCreateRequest = {
      productName: productName.trim(),
      quantity: parseInt(quantity),
      customerId: customerId?.trim(),
      notes: notes?.trim(),
    };

    const order = await orderService.createOrder(orderRequest);

    res.status(201).json({
      success: true,
      order: order,
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Error creating order:', error);
    }
    res.status(400).json({
      error: 'Failed to create order',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Get all orders
app.get('/api/orders', async (req: Request, res: Response) => {
  try {
    const orders = await orderService.getAllOrders();
    res.json({
      orders: orders,
      count: orders.length,
    });
  } catch (error) {
    console.error('Error fetching orders:', error);
    res.status(500).json({
      error: 'Failed to fetch orders',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Get specific order
app.get('/api/orders/:orderId', async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const order = await orderService.getOrder(orderId);

    if (!order) {
      return res.status(404).json({
        error: 'Order not found',
        orderId: orderId,
      });
    }

    res.json({
      order: order,
    });
  } catch (error) {
    console.error('Error fetching order:', error);
    res.status(500).json({
      error: 'Failed to fetch order',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Initialize and start server
async function startServer() {
  try {
    console.log('🚀 Starting Order Service...');

    // Wait for data service to be available
    await waitForDataService();

    // Initialize service and database
    await orderService.initialize();
    await orderService.initializeDatabase();

    // Connect to RabbitMQ
    try {
      await orderMessaging.connect();

      // Subscribe to order status updates
      await orderMessaging.subscribeToOrderStatusUpdates(
        async (event: OrderStatusUpdateEvent) => {
          console.log(
            `📥 Processing status update: ${event.orderId} -> ${event.status}`
          );
          await orderService.updateOrderStatus(
            event.orderId,
            event.status,
            event.message
          );
        }
      );
    } catch (error) {
      console.warn(
        '⚠️ RabbitMQ connection failed, continuing without messaging:',
        error
      );
    }

    // Start HTTP server
    app.listen(PORT, () => {
      console.log(`✅ Order Service API running on port ${PORT}`);
      console.log(`🌐 Health check: http://localhost:${PORT}/health`);
      console.log(`📋 Products: http://localhost:${PORT}/api/products`);
      console.log(`📦 Orders: http://localhost:${PORT}/api/orders`);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down Order Service...');
  await orderMessaging.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Shutting down Order Service...');
  await orderMessaging.close();
  process.exit(0);
});

// Start the server if this file is run directly
if (require.main === module) {
  startServer();
}

export default app;
export { orderService, OrderService };
