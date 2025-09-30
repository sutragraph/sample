import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import fs from 'fs/promises';
import path from 'path';
import { lock } from 'proper-lockfile';

interface InventoryItem {
  productId: string;
  productName: string;
  price: number;
  quantity: number;
  reservedQuantity: number;
  reorderLevel: number;
  lastUpdated: string;
}

interface Order {
  id: string;
  customerId?: string;
  items: Array<{
    product: {
      id: string;
      name: string;
      price: number;
    };
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
  totalAmount: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  notes?: string;
}

interface OrderDatabase {
  orders: Order[];
  lastId: number;
}

interface InventoryDatabase {
  inventory: InventoryItem[];
  lastUpdated: string;
}

class DataService {
  private ordersPath: string;
  private inventoryPath: string;
  private cachedOrders: OrderDatabase | null = null;
  private cachedInventory: InventoryDatabase | null = null;

  constructor() {
    this.ordersPath = path.join(__dirname, '../data/orders.json');
    this.inventoryPath = path.join(__dirname, '../data/inventory.json');
  }

  private async loadOrders(): Promise<OrderDatabase> {
    try {
      const data = await fs.readFile(this.ordersPath, 'utf-8');
      this.cachedOrders = JSON.parse(data);
      return this.cachedOrders!;
    } catch (error) {
      console.error('Error loading orders:', error);
      throw error;
    }
  }

  private async saveOrders(orders: OrderDatabase): Promise<void> {
    let release: (() => Promise<void>) | null = null;
    try {
      release = await lock(this.ordersPath, { retries: 5 });
      const tempData = JSON.stringify(orders, null, 2);
      await fs.writeFile(this.ordersPath, tempData);
      this.cachedOrders = orders;
    } finally {
      if (release) {
        await release();
      }
    }
  }

  private async loadInventory(): Promise<InventoryDatabase> {
    try {
      const data = await fs.readFile(this.inventoryPath, 'utf-8');
      this.cachedInventory = JSON.parse(data);
      return this.cachedInventory!;
    } catch (error) {
      console.error('Error loading inventory:', error);
      throw error;
    }
  }

  private async saveInventory(inventory: InventoryDatabase): Promise<void> {
    let release: (() => Promise<void>) | null = null;
    try {
      release = await lock(this.inventoryPath, { retries: 5 });
      const tempData = JSON.stringify(inventory, null, 2);
      await fs.writeFile(this.inventoryPath, tempData);
      this.cachedInventory = inventory;
    } finally {
      if (release) {
        await release();
      }
    }
  }

  private getDefaultInventory(): InventoryDatabase {
    return {
      inventory: [
        {
          productId: '1',
          productName: 'Laptop',
          price: 999.99,
          quantity: 25,
          reservedQuantity: 0,
          reorderLevel: 5,
          lastUpdated: new Date().toISOString(),
        },
        {
          productId: '2',
          productName: 'Mouse',
          price: 29.99,
          quantity: 150,
          reservedQuantity: 0,
          reorderLevel: 10,
          lastUpdated: new Date().toISOString(),
        },
        {
          productId: '3',
          productName: 'Keyboard',
          price: 79.99,
          quantity: 75,
          reservedQuantity: 0,
          reorderLevel: 5,
          lastUpdated: new Date().toISOString(),
        },
        {
          productId: '4',
          productName: 'Monitor',
          price: 299.99,
          quantity: 40,
          reservedQuantity: 0,
          reorderLevel: 3,
          lastUpdated: new Date().toISOString(),
        },
        {
          productId: '5',
          productName: 'Headphones',
          price: 149.99,
          quantity: 100,
          reservedQuantity: 0,
          reorderLevel: 5,
          lastUpdated: new Date().toISOString(),
        },
      ],
      lastUpdated: new Date().toISOString(),
    };
  }

  private getDefaultOrders(): OrderDatabase {
    return {
      orders: [],
      lastId: 0,
    };
  }

  async resetInventory(): Promise<void> {
    const defaultInventory = this.getDefaultInventory();
    await this.saveInventory(defaultInventory);
    console.log('📦 Inventory reset to default values');
  }

  async resetOrders(): Promise<void> {
    const defaultOrders = this.getDefaultOrders();
    await this.saveOrders(defaultOrders);
    console.log('📋 Orders reset to empty state');
  }

  async resetAll(): Promise<void> {
    await this.resetInventory();
    await this.resetOrders();
    console.log('🔄 All data reset to default state');
  }

  async getOrders(): Promise<Order[]> {
    const db = await this.loadOrders();
    return db.orders;
  }

  async getOrder(orderId: string): Promise<Order | null> {
    const db = await this.loadOrders();
    return db.orders.find((order) => order.id === orderId) || null;
  }

  async createOrder(order: Order): Promise<Order> {
    const db = await this.loadOrders();

    const existingOrder = db.orders.find((o) => o.id === order.id);
    if (existingOrder) {
      throw new Error(`Order with ID ${order.id} already exists`);
    }

    db.orders.push(order);
    db.lastId++;

    await this.saveOrders(db);
    return order;
  }

  async updateOrderStatus(
    orderId: string,
    status: string,
    message?: string
  ): Promise<Order | null> {
    const db = await this.loadOrders();
    const orderIndex = db.orders.findIndex((o) => o.id === orderId);

    if (orderIndex === -1) {
      return null;
    }

    const freshDb = await this.loadOrders();
    const freshOrder = freshDb.orders.find((o) => o.id === orderId);

    if (!freshOrder) {
      return null;
    }

    const originalOrder = db.orders[orderIndex];
    originalOrder.status = status;
    originalOrder.updatedAt = new Date().toISOString();

    if (message) {
      originalOrder.notes =
        (originalOrder.notes ? originalOrder.notes + '\n' : '') + message;
    }

    await this.saveOrders(db);
    return originalOrder;
  }

  async getInventory(): Promise<InventoryItem[]> {
    const db = await this.loadInventory();
    return db.inventory;
  }

  async getInventoryItem(productName: string): Promise<InventoryItem | null> {
    const db = await this.loadInventory();
    return (
      db.inventory.find(
        (item) => item.productName.toLowerCase() === productName.toLowerCase()
      ) || null
    );
  }

  async checkAvailability(
    productName: string,
    quantity: number
  ): Promise<boolean> {
    const item = await this.getInventoryItem(productName);
    if (!item) {
      return false;
    }

    const available = item.quantity - item.reservedQuantity;
    return available >= quantity;
  }

  async reserveStock(productName: string, quantity: number): Promise<boolean> {
    const db = await this.loadInventory();
    const item = db.inventory.find(
      (i) => i.productName.toLowerCase() === productName.toLowerCase()
    );

    if (!item) {
      return false;
    }

    const available = item.quantity - item.reservedQuantity;
    if (available < quantity) {
      return false;
    }

    item.reservedQuantity += quantity;
    item.lastUpdated = new Date().toISOString();

    await this.saveInventory(db);
    return true;
  }

  async fulfillOrder(productName: string, quantity: number): Promise<boolean> {
    const db = await this.loadInventory();
    const item = db.inventory.find(
      (i) => i.productName.toLowerCase() === productName.toLowerCase()
    );

    if (!item || item.reservedQuantity < quantity) {
      return false;
    }

    item.quantity -= quantity;
    item.reservedQuantity -= quantity;
    item.lastUpdated = new Date().toISOString();

    await this.saveInventory(db);
    return true;
  }

  async cancelReservation(
    productName: string,
    quantity: number
  ): Promise<boolean> {
    const db = await this.loadInventory();
    const item = db.inventory.find(
      (i) => i.productName.toLowerCase() === productName.toLowerCase()
    );

    if (!item) {
      return false;
    }

    item.reservedQuantity = Math.max(0, item.reservedQuantity - quantity);
    item.lastUpdated = new Date().toISOString();

    await this.saveInventory(db);
    return true;
  }
}

const app = express();
const dataService = new DataService();

app.use(cors());
app.use(express.json());

app.use((req: Request, res: Response, next: NextFunction) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    service: 'data-service',
    timestamp: new Date().toISOString(),
  });
});

app.get('/orders', async (req: Request, res: Response) => {
  try {
    const orders = await dataService.getOrders();
    res.json({ success: true, orders });
  } catch (error) {
    res.status(500).json({
      error: 'Failed to fetch orders',
      message: (error as Error).message,
    });
  }
});

app.get('/orders/:id', async (req: Request, res: Response) => {
  try {
    const order = await dataService.getOrder(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    return res.json({ success: true, order });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to fetch order',
      message: (error as Error).message,
    });
  }
});

app.post('/orders', async (req: Request, res: Response) => {
  try {
    const order = await dataService.createOrder(req.body);
    return res.status(201).json({ success: true, order });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to create order',
      message: (error as Error).message,
    });
  }
});

app.put('/orders/:id/status', async (req: Request, res: Response) => {
  try {
    const { status, message } = req.body;
    const order = await dataService.updateOrderStatus(
      req.params.id,
      status,
      message
    );

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    return res.json({ success: true, order });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to update order status',
      message: (error as Error).message,
    });
  }
});

app.get('/inventory', async (req: Request, res: Response) => {
  try {
    const inventory = await dataService.getInventory();
    return res.json({ success: true, inventory });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to fetch inventory',
      message: (error as Error).message,
    });
  }
});

app.get('/inventory/:product', async (req: Request, res: Response) => {
  try {
    const item = await dataService.getInventoryItem(req.params.product);
    if (!item) {
      return res.status(404).json({ error: 'Product not found' });
    }
    return res.json({ success: true, item });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to fetch inventory item',
      message: (error as Error).message,
    });
  }
});

app.post('/inventory/:product/check', async (req: Request, res: Response) => {
  try {
    const { quantity } = req.body;
    const available = await dataService.checkAvailability(
      req.params.product,
      quantity
    );
    return res.json({ success: true, available });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to check availability',
      message: (error as Error).message,
    });
  }
});

app.post('/inventory/:product/reserve', async (req: Request, res: Response) => {
  try {
    const { quantity } = req.body;
    const success = await dataService.reserveStock(
      req.params.product,
      quantity
    );
    return res.json({ success, reserved: success ? quantity : 0 });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to reserve stock',
      message: (error as Error).message,
    });
  }
});

app.post('/inventory/:product/fulfill', async (req: Request, res: Response) => {
  try {
    const { quantity } = req.body;
    const success = await dataService.fulfillOrder(
      req.params.product,
      quantity
    );
    return res.json({ success, fulfilled: success ? quantity : 0 });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to fulfill order',
      message: (error as Error).message,
    });
  }
});

app.delete(
  '/inventory/:product/reserve',
  async (req: Request, res: Response) => {
    try {
      const { quantity } = req.body;
      const success = await dataService.cancelReservation(
        req.params.product,
        quantity
      );
      return res.json({ success, cancelled: success ? quantity : 0 });
    } catch (error) {
      return res.status(500).json({
        error: 'Failed to cancel reservation',
        message: (error as Error).message,
      });
    }
  }
);

app.post('/reset', async (req: Request, res: Response) => {
  try {
    const { type } = req.body;

    if (type === 'inventory') {
      await dataService.resetInventory();
      return res.json({
        success: true,
        message: 'Inventory reset to default values',
      });
    } else if (type === 'orders') {
      await dataService.resetOrders();
      return res.json({
        success: true,
        message: 'Orders reset to empty state',
      });
    } else if (type === 'all' || !type) {
      await dataService.resetAll();
      return res.json({
        success: true,
        message: 'All data reset to default state',
      });
    } else {
      return res.status(400).json({
        error: "Invalid reset type. Use 'inventory', 'orders', or 'all'",
      });
    }
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to reset data',
      message: (error as Error).message,
    });
  }
});

const PORT = process.env.PORT || 3002;

app.listen(PORT, () => {
  console.log(`🚀 Data service running on port ${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
});

process.on('SIGINT', () => {
  console.log('🛑 Shutting down data service...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('🛑 Shutting down data service...');
  process.exit(0);
});
