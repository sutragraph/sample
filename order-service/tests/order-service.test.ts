import request from 'supertest';
import app, { orderService } from '../src/api';
import { OrderStatus } from '../src/models';
import fs from 'fs/promises';
import path from 'path';

// Mock the messaging module
jest.mock('../src/messaging', () => ({
  orderMessaging: {
    connect: jest.fn(),
    publishOrderCreated: jest.fn(),
    subscribeToOrderStatusUpdates: jest.fn(),
    close: jest.fn(),
  },
}));

describe('Order Service API', () => {
  const testDbPath = path.join(__dirname, '../../data/test-orders.json');

  beforeEach(async () => {
    // Clean up test database before each test
    try {
      await fs.unlink(testDbPath);
    } catch {
      // File doesn't exist, that's fine
    }

    // Initialize with test database path
    await orderService.initialize();
    await orderService.initializeDatabase();
  });

  afterEach(async () => {
    // Clean up test database after each test
    try {
      await fs.unlink(testDbPath);
    } catch {
      // File doesn't exist, that's fine
    }
  });

  describe('Health Check', () => {
    it('should return healthy status', async () => {
      const response = await request(app).get('/health');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('status', 'healthy');
      expect(response.body).toHaveProperty('service', 'order-service');
      expect(response.body).toHaveProperty('timestamp');
    });
  });

  describe('Product Catalog', () => {
    it('should return list of available products', async () => {
      const response = await request(app).get('/api/products');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('products');
      expect(Array.isArray(response.body.products)).toBe(true);
      expect(response.body.products.length).toBeGreaterThan(0);

      // Check product structure
      const product = response.body.products[0];
      expect(product).toHaveProperty('id');
      expect(product).toHaveProperty('name');
      expect(product).toHaveProperty('price');
      expect(typeof product.price).toBe('number');
    });

    it('should include Laptop in product catalog', async () => {
      const response = await request(app).get('/api/products');

      expect(response.status).toBe(200);
      const laptopProduct = response.body.products.find((p: any) => p.name === 'Laptop');
      expect(laptopProduct).toBeDefined();
      expect(laptopProduct.price).toBe(999.99);
    });
  });

  describe('Order Creation', () => {
    it('should create a new order with valid data', async () => {
      const orderData = {
        productName: 'Laptop',
        quantity: 2,
        customerId: 'customer123',
        notes: 'Urgent order'
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('order');

      const order = response.body.order;
      expect(order).toHaveProperty('id');
      expect(order).toHaveProperty('customerId', 'customer123');
      expect(order).toHaveProperty('status', OrderStatus.PENDING);
      expect(order).toHaveProperty('totalAmount', 1999.98); // 2 * 999.99
      expect(order).toHaveProperty('notes', 'Urgent order');
      expect(order.items).toHaveLength(1);
      expect(order.items[0].product.name).toBe('Laptop');
      expect(order.items[0].quantity).toBe(2);
    });

    it('should handle order creation without customer ID', async () => {
      const orderData = {
        productName: 'Mouse',
        quantity: 1
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.order.customerId).toBeUndefined();
    });

    it('should calculate correct total price for multiple quantities', async () => {
      const orderData = {
        productName: 'Headphones',
        quantity: 3
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.order.totalAmount).toBe(449.97); // 3 * 149.99
      expect(response.body.order.items[0].totalPrice).toBe(449.97);
    });

    it('should reject order with invalid product', async () => {
      const orderData = {
        productName: 'NonExistentProduct',
        quantity: 1
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
      expect(response.body.message).toContain('not found in catalog');
    });

    it('should reject order with zero quantity', async () => {
      const orderData = {
        productName: 'Laptop',
        quantity: 0
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
      expect(response.body.message).toContain('must be greater than 0');
    });

    it('should reject order with negative quantity', async () => {
      const orderData = {
        productName: 'Laptop',
        quantity: -1
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('must be greater than 0');
    });

    it('should reject order with missing required fields', async () => {
      const response = await request(app)
        .post('/api/orders')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Missing required fields');
    });
  });

  describe('Order Retrieval', () => {
    let createdOrderId: string;

    beforeEach(async () => {
      // Create an order for testing
      const orderData = {
        productName: 'Monitor',
        quantity: 1,
        customerId: 'test-customer'
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      createdOrderId = response.body.order.id;
    });

    it('should retrieve all orders', async () => {
      const response = await request(app).get('/api/orders');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('orders');
      expect(response.body).toHaveProperty('count', 1);
      expect(Array.isArray(response.body.orders)).toBe(true);
      expect(response.body.orders[0].id).toBe(createdOrderId);
    });

    it('should retrieve specific order by ID', async () => {
      const response = await request(app).get(`/api/orders/${createdOrderId}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('order');
      expect(response.body.order.id).toBe(createdOrderId);
      expect(response.body.order.items[0].product.name).toBe('Monitor');
    });

    it('should return 404 for non-existent order', async () => {
      const nonExistentId = '00000000-0000-0000-0000-000000000000';
      const response = await request(app).get(`/api/orders/${nonExistentId}`);

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'Order not found');
      expect(response.body).toHaveProperty('orderId', nonExistentId);
    });
  });

  describe('Order Status Updates', () => {
    it('should update order status correctly', async () => {
      // First create an order
      const orderData = {
        productName: 'Keyboard',
        quantity: 1
      };

      const createResponse = await request(app)
        .post('/api/orders')
        .send(orderData);

      const orderId = createResponse.body.order.id;

      // Update the order status directly through service
      const updatedOrder = await orderService.updateOrderStatus(
        orderId,
        OrderStatus.FULFILLED,
        'Successfully processed'
      );

      expect(updatedOrder).not.toBeNull();
      expect(updatedOrder?.status).toBe(OrderStatus.FULFILLED);
      expect(updatedOrder?.notes).toContain('Successfully processed');

      // Verify through API
      const getResponse = await request(app).get(`/api/orders/${orderId}`);
      expect(getResponse.body.order.status).toBe(OrderStatus.FULFILLED);
    });
  });

  describe('Business Logic', () => {
    it('should calculate correct item prices', async () => {
      const orderData = {
        productName: 'Monitor',
        quantity: 2
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      const order = response.body.order;
      const item = order.items[0];

      expect(item.unitPrice).toBe(299.99);
      expect(item.quantity).toBe(2);
      expect(item.totalPrice).toBe(599.98); // 2 * 299.99
      expect(order.totalAmount).toBe(599.98);
    });

    it('should set correct timestamps', async () => {
      const beforeCreate = new Date();

      const orderData = {
        productName: 'Mouse',
        quantity: 1
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      const afterCreate = new Date();
      const order = response.body.order;

      const createdAt = new Date(order.createdAt);
      const updatedAt = new Date(order.updatedAt);

      expect(createdAt).toBeInstanceOf(Date);
      expect(updatedAt).toBeInstanceOf(Date);
      expect(createdAt.getTime()).toBeGreaterThanOrEqual(beforeCreate.getTime());
      expect(createdAt.getTime()).toBeLessThanOrEqual(afterCreate.getTime());
      expect(updatedAt.getTime()).toBeGreaterThanOrEqual(createdAt.getTime());
    });

    it('should handle case-insensitive product names', async () => {
      const orderData = {
        productName: 'LAPTOP', // uppercase
        quantity: 1
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(201);
      expect(response.body.order.items[0].product.name).toBe('Laptop');
    });

    it('should trim whitespace from input fields', async () => {
      const orderData = {
        productName: '  Laptop  ',
        quantity: 1,
        customerId: '  customer123  ',
        notes: '  Important order  '
      };

      const response = await request(app)
        .post('/api/orders')
        .send(orderData);

      expect(response.status).toBe(201);
      const order = response.body.order;
      expect(order.customerId).toBe('customer123');
      expect(order.notes).toBe('Important order');
    });
  });

  describe('Multiple Orders', () => {
    it('should handle creating multiple orders', async () => {
      const orders = [
        { productName: 'Laptop', quantity: 1 },
        { productName: 'Mouse', quantity: 2 },
        { productName: 'Keyboard', quantity: 1 }
      ];

      const createdOrders = [];
      for (const orderData of orders) {
        const response = await request(app)
          .post('/api/orders')
          .send(orderData);

        expect(response.status).toBe(201);
        createdOrders.push(response.body.order);
      }

      // Get all orders and verify
      const response = await request(app).get('/api/orders');
      expect(response.status).toBe(200);
      expect(response.body.count).toBe(3);
      expect(response.body.orders).toHaveLength(3);
    });

    it('should sort orders by creation date (newest first)', async () => {
      // Create multiple orders with small delays
      const firstOrder = await request(app)
        .post('/api/orders')
        .send({ productName: 'Mouse', quantity: 1 });

      await new Promise(resolve => setTimeout(resolve, 100));

      const secondOrder = await request(app)
        .post('/api/orders')
        .send({ productName: 'Keyboard', quantity: 1 });

      const response = await request(app).get('/api/orders');

      expect(response.status).toBe(200);
      expect(response.body.orders[0].id).toBe(secondOrder.body.order.id);
      expect(response.body.orders[1].id).toBe(firstOrder.body.order.id);
    });
  });
});
