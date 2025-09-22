#!/usr/bin/env node

import { Command } from 'commander';
import { v4 as uuidv4 } from 'uuid';
import {
  OrderCreateRequest,
  CliCreateOrderOptions,
  CliOrderStatusOptions,
  OrderStatus,
  loadProducts,
  Product,
} from './models';
import { orderService } from './api';
import { orderMessaging } from './messaging';

// Colors for terminal output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
};

function colorize(text: string, color: keyof typeof colors): string {
  return `${colors[color]}${text}${colors.reset}`;
}

function formatPrice(price: number): string {
  return `$${price.toFixed(2)}`;
}

function formatDate(date: Date): string {
  return date.toLocaleString();
}

function getStatusColor(status: OrderStatus): keyof typeof colors {
  switch (status) {
    case OrderStatus.PENDING:
      return 'yellow';
    case OrderStatus.PROCESSING:
      return 'blue';
    case OrderStatus.FULFILLED:
      return 'green';
    case OrderStatus.FAILED:
      return 'red';
    case OrderStatus.CANCELLED:
      return 'magenta';
    default:
      return 'white';
  }
}

async function initializeServices(): Promise<void> {
  try {
    // Initialize service (loads products) and database
    await orderService.initialize();
    await orderService.initializeDatabase();
    console.log(colorize('✅ Order service initialized', 'green'));
  } catch (error) {
    console.error(
      colorize('❌ Failed to initialize order service:', 'red'),
      error
    );
    throw error;
  }
}

// Command implementations

async function createOrder(options: CliCreateOrderOptions): Promise<void> {
  try {
    await initializeServices();

    // Basic validation
    if (!options.product || !options.quantity) {
      console.error(colorize('❌ Product and quantity are required', 'red'));
      process.exit(1);
    }

    const quantity = parseInt(options.quantity);
    if (isNaN(quantity) || quantity <= 0) {
      console.error(
        colorize(
          '❌ Invalid quantity. Please provide a positive number.',
          'red'
        )
      );
      process.exit(1);
    }

    // Load products
    const products = await loadProducts();

    // Check if product exists
    const product = products.find(
      (p) => p.name.toLowerCase() === options.product.toLowerCase()
    );

    if (!product) {
      console.error(
        colorize(`❌ Product "${options.product}" not found.`, 'red')
      );
      console.log(colorize('\n📋 Available products:', 'cyan'));
      products.forEach((p) => {
        console.log(
          `  • ${colorize(p.name, 'white')} - ${colorize(
            formatPrice(p.price),
            'green'
          )}`
        );
      });
      process.exit(1);
    }

    const orderRequest: OrderCreateRequest = {
      productName: options.product,
      quantity: quantity,
      customerId: options.customer,
      notes: options.notes,
    };

    console.log(colorize('🔄 Creating order...', 'blue'));

    const order = await orderService.createOrder(orderRequest);

    console.log(colorize('\n✅ Order created successfully!', 'green'));
    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));
    console.log(colorize('📦 Order Details:', 'bright'));
    console.log(`   ID: ${colorize(order.id, 'cyan')}`);
    console.log(`   Product: ${colorize(product.name, 'white')}`);
    console.log(`   Quantity: ${colorize(quantity.toString(), 'yellow')}`);
    console.log(
      `   Unit Price: ${colorize(formatPrice(product.price), 'green')}`
    );
    console.log(
      `   Total: ${colorize(formatPrice(order.totalAmount), 'green')}`
    );
    console.log(
      `   Status: ${colorize(order.status, getStatusColor(order.status))}`
    );
    console.log(
      `   Created: ${colorize(formatDate(order.createdAt), 'white')}`
    );

    if (order.customerId) {
      console.log(`   Customer: ${colorize(order.customerId, 'white')}`);
    }

    if (order.notes) {
      console.log(`   Notes: ${colorize(order.notes, 'white')}`);
    }

    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));
    console.log(
      colorize('💡 Use the following command to check status:', 'blue')
    );
    console.log(
      colorize(`   npm run cli order status --order-id ${order.id}`, 'cyan')
    );
  } catch (error) {
    console.error(colorize('❌ Failed to create order:', 'red'));
    console.error(error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }
}

async function checkOrderStatus(options: CliOrderStatusOptions): Promise<void> {
  try {
    await initializeServices();

    const order = await orderService.getOrder(options.orderId);

    if (!order) {
      console.error(
        colorize(`❌ Order "${options.orderId}" not found.`, 'red')
      );
      process.exit(1);
    }

    console.log(colorize('\n📦 Order Status', 'bright'));
    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));
    console.log(`   ID: ${colorize(order.id, 'cyan')}`);
    console.log(
      `   Status: ${colorize(order.status, getStatusColor(order.status))}`
    );
    console.log(
      `   Created: ${colorize(formatDate(order.createdAt), 'white')}`
    );
    console.log(
      `   Updated: ${colorize(formatDate(order.updatedAt), 'white')}`
    );
    console.log(
      `   Total: ${colorize(formatPrice(order.totalAmount), 'green')}`
    );

    if (order.customerId) {
      console.log(`   Customer: ${colorize(order.customerId, 'white')}`);
    }

    console.log(colorize('\n📋 Items:', 'blue'));
    order.items.forEach((item, index) => {
      console.log(`   ${index + 1}. ${colorize(item.product.name, 'white')}`);
      console.log(
        `      Quantity: ${colorize(item.quantity.toString(), 'yellow')}`
      );
      console.log(
        `      Unit Price: ${colorize(formatPrice(item.unitPrice), 'green')}`
      );
      console.log(
        `      Total: ${colorize(formatPrice(item.totalPrice), 'green')}`
      );
    });

    if (order.notes) {
      console.log(colorize('\n📝 Notes:', 'blue'));
      console.log(`   ${order.notes}`);
    }

    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));
  } catch (error) {
    console.error(colorize('❌ Failed to fetch order status:', 'red'));
    console.error(error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }
}

async function listOrders(): Promise<void> {
  try {
    await initializeServices();

    const orders = await orderService.getAllOrders();

    if (orders.length === 0) {
      console.log(colorize('📦 No orders found.', 'yellow'));
      console.log(colorize('💡 Create your first order with:', 'blue'));
      console.log(
        colorize(
          '   npm run cli order create --product "Laptop" --quantity 1',
          'cyan'
        )
      );
      return;
    }

    console.log(colorize(`\n📦 Orders (${orders.length} total)`, 'bright'));
    console.log(
      colorize(
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        'cyan'
      )
    );

    orders.forEach((order, index) => {
      const statusColor = getStatusColor(order.status);
      const productName = order.items[0]?.product.name || 'Unknown';
      const quantity = order.items[0]?.quantity || 0;

      console.log(
        `${colorize((index + 1).toString().padStart(3), 'white')}. ${colorize(
          order.id,
          'cyan'
        )}`
      );
      console.log(
        `     Product: ${colorize(productName, 'white')} (${colorize(
          quantity.toString(),
          'yellow'
        )}x)`
      );
      console.log(`     Status: ${colorize(order.status, statusColor)}`);
      console.log(
        `     Total: ${colorize(formatPrice(order.totalAmount), 'green')}`
      );
      console.log(
        `     Created: ${colorize(formatDate(order.createdAt), 'white')}`
      );

      if (index < orders.length - 1) {
        console.log(
          colorize(
            '     ─────────────────────────────────────────────────────────────────────────────────────────',
            'cyan'
          )
        );
      }
    });

    console.log(
      colorize(
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        'cyan'
      )
    );
    console.log(colorize('💡 Check specific order status with:', 'blue'));
    console.log(
      colorize('   npm run cli order status --order-id <ORDER_ID>', 'cyan')
    );
  } catch (error) {
    console.error(colorize('❌ Failed to fetch orders:', 'red'));
    console.error(error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }
}

async function showProducts(): Promise<void> {
  try {
    console.log(colorize('\n📋 Product Catalog', 'bright'));
    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));

    const products = await loadProducts();

    products.forEach((product, index) => {
      console.log(
        `${colorize((index + 1).toString().padStart(2), 'white')}. ${colorize(
          product.name,
          'white'
        )}`
      );
      console.log(
        `    Price: ${colorize(formatPrice(product.price), 'green')}`
      );
      console.log(`    ID: ${colorize(product.id, 'cyan')}`);

      if (index < products.length - 1) {
        console.log(
          colorize('    ─────────────────────────────────────────', 'cyan')
        );
      }
    });

    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));
    console.log(colorize('💡 Create an order with:', 'blue'));
    console.log(
      colorize(
        '   npm run cli order create --product "<PRODUCT_NAME>" --quantity <NUMBER>',
        'cyan'
      )
    );
  } catch (error) {
    console.error(colorize('❌ Failed to show products:', 'red'));
    console.error(error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }
}

// CLI Program setup
const program = new Command();

program
  .name('order-cli')
  .description('Order Management CLI - Microservices Demo')
  .version('1.0.0');

// Order command group
const orderCommand = program
  .command('order')
  .description('Order management commands');

// Create order command
orderCommand
  .command('create')
  .description('Create a new order')
  .requiredOption('-p, --product <product>', 'Product name to order')
  .requiredOption('-q, --quantity <quantity>', 'Quantity to order')
  .option('-c, --customer <customer>', 'Customer ID or name')
  .option('-n, --notes <notes>', 'Additional notes for the order')
  .action(async (options: CliCreateOrderOptions) => {
    await createOrder(options);
  });

// Check order status command
orderCommand
  .command('status')
  .description('Check order status')
  .requiredOption('-i, --order-id <orderId>', 'Order ID to check')
  .action(async (options: CliOrderStatusOptions) => {
    await checkOrderStatus(options);
  });

// List orders command
orderCommand
  .command('list')
  .description('List all orders')
  .action(async () => {
    await listOrders();
  });

// Show products command
program
  .command('products')
  .description('Show available products')
  .action(async () => {
    await showProducts();
  });

// Global error handler
program.exitOverride();

process.on('uncaughtException', (error) => {
  console.error(colorize('❌ Uncaught exception:', 'red'), error);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error(colorize('❌ Unhandled rejection:', 'red'), reason);
  process.exit(1);
});

// Parse arguments and run
if (require.main === module) {
  // Show help if no arguments provided
  if (process.argv.length === 2) {
    console.log(colorize('🛍️  Order Management CLI', 'bright'));
    console.log(colorize('━━━━━━━━━━━━━━━━━━━━━━━━━', 'cyan'));
    console.log(colorize('Welcome to the Order Management System!', 'white'));
    console.log('');
    program.help();
  } else {
    program.parse();
  }
}

export default program;
