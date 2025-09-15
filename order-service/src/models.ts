import fs from "fs/promises";
import path from "path";

export enum OrderStatus {
  PENDING = "pending",
  PROCESSING = "processing",
  FULFILLED = "fulfilled",
  FAILED = "failed",
  CANCELLED = "cancelled",
}

export interface Product {
  id: string;
  name: string;
  price: number;
}

export interface OrderItem {
  product: Product;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface Order {
  id: string;
  customerId?: string;
  items: OrderItem[];
  totalAmount: number;
  status: OrderStatus;
  createdAt: Date;
  updatedAt: Date;
  notes?: string;
}

export interface OrderCreateRequest {
  productName: string;
  quantity: number;
  customerId?: string;
  notes?: string;
}

// Message types for RabbitMQ communication
export interface OrderCreatedEvent {
  orderId: string;
  productName: string;
  quantity: number;
  timestamp: Date;
}

export interface OrderStatusUpdateEvent {
  orderId: string;
  status: OrderStatus;
  message?: string;
  timestamp: Date;
}

// CLI Command types
export interface CliCreateOrderOptions {
  product: string;
  quantity: string;
  customer?: string;
  notes?: string;
}

export interface CliOrderStatusOptions {
  orderId: string;
}

// Database/Storage interface
export interface OrderDatabase {
  orders: Order[];
  lastId: number;
}

// Load product catalog from inventory data
export async function loadProducts(): Promise<Product[]> {
  const inventoryPath = path.join(__dirname, "../../data/inventory.json");
  const data = await fs.readFile(inventoryPath, "utf-8");
  const inventoryData = JSON.parse(data);
  return inventoryData.inventory.map((item: any) => ({
    id: item.productId,
    name: item.productName,
    price: item.price,
  }));
}
