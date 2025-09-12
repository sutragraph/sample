export enum OrderStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  FULFILLED = 'fulfilled',
  FAILED = 'failed',
  CANCELLED = 'cancelled'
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

// Default product catalog for demo purposes
export const DEFAULT_PRODUCTS: Product[] = [
  { id: '1', name: 'Laptop', price: 999.99 },
  { id: '2', name: 'Mouse', price: 29.99 },
  { id: '3', name: 'Keyboard', price: 79.99 },
  { id: '4', name: 'Monitor', price: 299.99 },
  { id: '5', name: 'Headphones', price: 149.99 }
];
