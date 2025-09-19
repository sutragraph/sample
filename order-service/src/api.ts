import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import { v4 as uuidv4 } from "uuid";
import fs from "fs/promises";
import path from "path";
import {
  Order,
  OrderStatus,
  OrderCreateRequest,
  OrderDatabase,
  OrderCreatedEvent,
  OrderStatusUpdateEvent,
  Product,
  loadProducts,
} from "./models";
import { orderMessaging } from "./messaging";

const app = express();
const PORT = process.env.PORT || 3001;
const DB_FILE = path.join(__dirname, "../../data/orders.json");

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS middleware
app.use(
  cors({
    origin: ["http://localhost:8080", "http://0.0.0.0:8080"],
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Origin",
      "X-Requested-With",
      "Content-Type",
      "Accept",
      "Authorization",
    ],
  }),
);

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV !== "test") {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  }
  next();
});

// Error handling middleware
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error("API Error:", err);
  res.status(500).json({
    error: "Internal server error",
    message: err.message,
  });
});

class OrderService {
  private dbPath: string;
  private products: Product[] = [];

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async initialize(): Promise<void> {
    this.products = await loadProducts();
  }

  async initializeDatabase(): Promise<void> {
    try {
      // Ensure data directory exists
      const dataDir = path.dirname(this.dbPath);
      await fs.mkdir(dataDir, { recursive: true });

      // Check if database file exists
      try {
        await fs.access(this.dbPath);
      } catch {
        // File doesn't exist, create it
        const initialDb: OrderDatabase = {
          orders: [],
          lastId: 0,
        };
        await fs.writeFile(this.dbPath, JSON.stringify(initialDb, null, 2));
        console.log("📁 Orders database initialized");
      }
    } catch (error) {
      console.error("❌ Error initializing database:", error);
      throw error;
    }
  }

  async loadDatabase(): Promise<OrderDatabase> {
    try {
      const data = await fs.readFile(this.dbPath, "utf-8");
      const db = JSON.parse(data);

      // Convert date strings back to Date objects
      db.orders = db.orders.map((order: any) => ({
        ...order,
        createdAt: new Date(order.createdAt),
        updatedAt: new Date(order.updatedAt),
      }));

      return db;
    } catch (error) {
      console.error("❌ Error loading database:", error);
      throw error;
    }
  }

  async saveDatabase(db: OrderDatabase): Promise<void> {
    try {
      await fs.writeFile(this.dbPath, JSON.stringify(db, null, 2));
    } catch (error) {
      console.error("❌ Error saving database:", error);
      throw error;
    }
  }

  async createOrder(request: OrderCreateRequest): Promise<Order> {
    const db = await this.loadDatabase();

    // Find product in catalog
    const product = this.products.find(
      (p) => p.name.toLowerCase() === request.productName.toLowerCase(),
    );

    if (!product) {
      throw new Error(`Product "${request.productName}" not found in catalog`);
    }

    if (request.quantity <= 0) {
      throw new Error("Quantity must be positive");
    }

    // Generate new order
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

    // Add to database
    db.orders.push(order);
    db.lastId++;
    await this.saveDatabase(db);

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
      console.error("⚠️ Failed to publish order created event:", error);
      // Don't fail the order creation if messaging fails
    }

    if (process.env.NODE_ENV !== "test") {
      console.log(
        `✅ Order created: ${orderId} - ${quantity}x ${product.name}`,
      );
    }
    return order;
  }

  async getOrder(orderId: string): Promise<Order | null> {
    const db = await this.loadDatabase();
    return db.orders.find((order) => order.id === orderId) || null;
  }

  async getAllOrders(): Promise<Order[]> {
    const db = await this.loadDatabase();
    return db.orders.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    message?: string,
  ): Promise<Order | null> {
    const db = await this.loadDatabase();
    const order = db.orders.find((o) => o.id === orderId);

    if (!order) {
      return null;
    }

    order.status = status;
    order.updatedAt = new Date();
    if (message) {
      order.notes = (order.notes ? order.notes + "\n" : "") + message;
    }

    await this.saveDatabase(db);
    if (process.env.NODE_ENV !== "test") {
      console.log(`📝 Order ${orderId} status updated to: ${status}`);
    }

    return order;
  }

  getProductCatalog(): Product[] {
    return this.products;
  }
}

// Initialize service
const orderService = new OrderService(DB_FILE);

// API Routes

// Health check
app.get("/health", (req: Request, res: Response) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    service: "order-service",
  });
});

// Get product catalog
app.get("/api/products", (req: Request, res: Response) => {
  res.json({
    products: orderService.getProductCatalog(),
  });
});

// Create new order
app.post("/api/orders", async (req: Request, res: Response) => {
  try {
    const { productName, quantity, customerId, notes } = req.body;

    if (!productName || quantity == null) {
      return res.status(400).json({
        error: "Missing required fields: productName, quantity",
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
    if (process.env.NODE_ENV !== "test") {
      console.error("Error creating order:", error);
    }
    res.status(400).json({
      error: "Failed to create order",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// Get all orders
app.get("/api/orders", async (req: Request, res: Response) => {
  try {
    const orders = await orderService.getAllOrders();
    res.json({
      orders: orders,
      count: orders.length,
    });
  } catch (error) {
    console.error("Error fetching orders:", error);
    res.status(500).json({
      error: "Failed to fetch orders",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// Get specific order
app.get("/api/orders/:orderId", async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params;
    const order = await orderService.getOrder(orderId);

    if (!order) {
      return res.status(404).json({
        error: "Order not found",
        orderId: orderId,
      });
    }

    res.json({
      order: order,
    });
  } catch (error) {
    console.error("Error fetching order:", error);
    res.status(500).json({
      error: "Failed to fetch order",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// Initialize and start server
async function startServer() {
  try {
    console.log("🚀 Starting Order Service...");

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
            `📥 Processing status update: ${event.orderId} -> ${event.status}`,
          );
          await orderService.updateOrderStatus(
            event.orderId,
            event.status,
            event.message,
          );
        },
      );
    } catch (error) {
      console.warn(
        "⚠️ RabbitMQ connection failed, continuing without messaging:",
        error,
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
    console.error("❌ Failed to start server:", error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\n🛑 Shutting down Order Service...");
  await orderMessaging.close();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\n🛑 Shutting down Order Service...");
  await orderMessaging.close();
  process.exit(0);
});

// Start the server if this file is run directly
if (require.main === module) {
  startServer();
}

export default app;
export { orderService, OrderService };
