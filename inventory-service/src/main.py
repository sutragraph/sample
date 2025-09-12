#!/usr/bin/env python3

import asyncio
import json
import logging
import os
import sys
import argparse
from datetime import datetime
from typing import Dict, List, Optional, Any
from pathlib import Path

import pika
from pika.adapters.asyncio_connection import AsyncioConnection
from pika.exchange_type import ExchangeType

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler('inventory-service.log')
    ]
)

logger = logging.getLogger(__name__)

class InventoryItem:
    """Represents an inventory item"""
    def __init__(self, product_id: str, name: str, stock: int, reserved: int = 0):
        self.product_id = product_id
        self.name = name
        self.stock = stock
        self.reserved = reserved

    @property
    def available(self) -> int:
        """Get available stock (total - reserved)"""
        return max(0, self.stock - self.reserved)

    def to_dict(self) -> Dict[str, Any]:
        return {
            'product_id': self.product_id,
            'name': self.name,
            'stock': self.stock,
            'reserved': self.reserved,
            'available': self.available
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> 'InventoryItem':
        return cls(
            product_id=data['product_id'],
            name=data['name'],
            stock=data['stock'],
            reserved=data.get('reserved', 0)
        )

class InventoryDatabase:
    """Simple JSON-based inventory database"""

    def __init__(self, db_path: str = 'data/inventory.json'):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.inventory: Dict[str, InventoryItem] = {}
        self._initialize_db()

    def _initialize_db(self) -> None:
        """Initialize database with default inventory"""
        try:
            if self.db_path.exists():
                self._load_from_file()
            else:
                self._create_default_inventory()
                self._save_to_file()
            logger.info(f"📁 Inventory database initialized with {len(self.inventory)} items")
        except Exception as e:
            logger.error(f"❌ Error initializing database: {e}")
            raise

    def _create_default_inventory(self) -> None:
        """Create default inventory items"""
        default_items = [
            InventoryItem('1', 'Laptop', 10),
            InventoryItem('2', 'Mouse', 25),
            InventoryItem('3', 'Keyboard', 15),
            InventoryItem('4', 'Monitor', 8),
            InventoryItem('5', 'Headphones', 20)
        ]

        for item in default_items:
            self.inventory[item.name.lower()] = item

    def _load_from_file(self) -> None:
        """Load inventory from JSON file"""
        with open(self.db_path, 'r') as f:
            data = json.load(f)

        for item_data in data.get('inventory', []):
            item = InventoryItem.from_dict(item_data)
            self.inventory[item.name.lower()] = item

    def _save_to_file(self) -> None:
        """Save inventory to JSON file"""
        data = {
            'inventory': [item.to_dict() for item in self.inventory.values()],
            'last_updated': datetime.now().isoformat()
        }

        with open(self.db_path, 'w') as f:
            json.dump(data, f, indent=2)

    def get_item(self, product_name: str) -> Optional[InventoryItem]:
        """Get inventory item by product name"""
        return self.inventory.get(product_name.lower())

    def check_availability(self, product_name: str, quantity: int) -> bool:
        """Check if product is available in requested quantity"""
        item = self.get_item(product_name)
        if not item:
            return False
        return item.available >= quantity

    def reserve_stock(self, product_name: str, quantity: int) -> bool:
        """Reserve stock for an order"""
        item = self.get_item(product_name)
        if not item or item.available < quantity:
            return False

        item.reserved += quantity
        self._save_to_file()
        logger.info(f"📦 Reserved {quantity}x {product_name} (Available: {item.available})")
        return True

    def fulfill_order(self, product_name: str, quantity: int) -> bool:
        """Fulfill order by reducing stock and reserved quantities"""
        item = self.get_item(product_name)
        if not item or item.reserved < quantity:
            return False

        item.stock -= quantity
        item.reserved -= quantity
        self._save_to_file()
        logger.info(f"✅ Fulfilled {quantity}x {product_name} (Stock: {item.stock}, Reserved: {item.reserved})")
        return True

    def cancel_reservation(self, product_name: str, quantity: int) -> bool:
        """Cancel reservation and return stock to available"""
        item = self.get_item(product_name)
        if not item:
            return False

        item.reserved = max(0, item.reserved - quantity)
        self._save_to_file()
        logger.info(f"↩️ Cancelled reservation for {quantity}x {product_name}")
        return True

    def get_all_inventory(self) -> List[Dict[str, Any]]:
        """Get all inventory items"""
        return [item.to_dict() for item in self.inventory.values()]

class InventoryService:
    """Main inventory service with RabbitMQ integration"""

    def __init__(self, rabbitmq_url: str = 'amqp://localhost:5672'):
        self.rabbitmq_url = rabbitmq_url
        self.connection: Optional[AsyncioConnection] = None
        self.channel = None
        self.database = InventoryDatabase()

        # Queue and exchange configuration
        self.exchange_name = 'orders.exchange'
        self.order_created_queue = 'order.created'
        self.order_status_queue = 'order.status.updates'

    async def connect_to_rabbitmq(self) -> None:
        """Connect to RabbitMQ"""
        try:
            logger.info("🔌 Connecting to RabbitMQ...")

            # Parse connection parameters
            parameters = pika.URLParameters(self.rabbitmq_url)

            # Create async connection
            self.connection = AsyncioConnection(
                parameters,
                on_open_callback=self._on_connection_open,
                on_open_error_callback=self._on_connection_open_error,
                on_close_callback=self._on_connection_closed
            )

        except Exception as e:
            logger.error(f"❌ Failed to connect to RabbitMQ: {e}")
            raise

    def _on_connection_open(self, connection) -> None:
        """Called when connection to RabbitMQ is established"""
        logger.info("✅ Connected to RabbitMQ")
        connection.channel(on_open_callback=self._on_channel_open)

    def _on_connection_open_error(self, connection, err) -> None:
        """Called when connection to RabbitMQ fails"""
        logger.error(f"❌ RabbitMQ connection failed: {err}")
        asyncio.get_event_loop().stop()

    def _on_connection_closed(self, connection, reason) -> None:
        """Called when connection to RabbitMQ is closed"""
        logger.warning(f"🔌 RabbitMQ connection closed: {reason}")
        if not connection.is_closing:
            asyncio.get_event_loop().stop()

    def _on_channel_open(self, channel) -> None:
        """Called when RabbitMQ channel is opened"""
        logger.info("📡 RabbitMQ channel opened")
        self.channel = channel
        self.channel.add_on_close_callback(self._on_channel_closed)
        self._setup_exchange()

    def _on_channel_closed(self, channel, reason) -> None:
        """Called when RabbitMQ channel is closed"""
        logger.warning(f"📡 RabbitMQ channel closed: {reason}")
        if self.connection and not self.connection.is_closing:
            self.connection.close()

    def _setup_exchange(self) -> None:
        """Set up RabbitMQ exchange"""
        logger.info("🔧 Setting up RabbitMQ exchange...")
        self.channel.exchange_declare(
            exchange=self.exchange_name,
            exchange_type=ExchangeType.topic,
            durable=True,
            callback=self._on_exchange_declare
        )

    def _on_exchange_declare(self, method_frame) -> None:
        """Called when exchange is declared"""
        logger.info("📋 Exchange declared, setting up queues...")

        # Declare order created queue
        self.channel.queue_declare(
            queue=self.order_created_queue,
            durable=True,
            callback=self._on_order_created_queue_declare
        )

    def _on_order_created_queue_declare(self, method_frame) -> None:
        """Called when order created queue is declared"""
        # Bind queue to exchange
        self.channel.queue_bind(
            exchange=self.exchange_name,
            queue=self.order_created_queue,
            routing_key='order.created',
            callback=self._on_order_created_queue_bind
        )

    def _on_order_created_queue_bind(self, method_frame) -> None:
        """Called when order created queue is bound"""
        # Declare order status queue
        self.channel.queue_declare(
            queue=self.order_status_queue,
            durable=True,
            callback=self._on_order_status_queue_declare
        )

    def _on_order_status_queue_declare(self, method_frame) -> None:
        """Called when order status queue is declared"""
        logger.info("✅ RabbitMQ setup complete, starting to consume messages...")

        # Start consuming order created events
        self.channel.basic_consume(
            queue=self.order_created_queue,
            on_message_callback=self._on_order_created_message,
            auto_ack=False
        )

    def _on_order_created_message(self, channel, method, properties, body) -> None:
        """Handle order created message"""
        try:
            # Parse message
            message = json.loads(body.decode('utf-8'))
            order_id = message.get('orderId')
            product_name = message.get('productName')
            quantity = message.get('quantity')

            logger.info(f"📥 Processing order {order_id}: {quantity}x {product_name}")

            # Process the order
            success, status_message = self._process_order(order_id, product_name, quantity)

            # Send status update
            status = 'fulfilled' if success else 'failed'
            self._send_order_status_update(order_id, status, status_message)

            # Acknowledge message
            channel.basic_ack(delivery_tag=method.delivery_tag)

        except Exception as e:
            logger.error(f"❌ Error processing order created message: {e}")
            # Reject and requeue message
            channel.basic_nack(delivery_tag=method.delivery_tag, requeue=True)

    def _process_order(self, order_id: str, product_name: str, quantity: int) -> tuple[bool, str]:
        """Process order fulfillment"""
        try:
            # Check if product exists
            item = self.database.get_item(product_name)
            if not item:
                message = f"Product '{product_name}' not found in inventory"
                logger.warning(f"⚠️ Order {order_id}: {message}")
                return False, message

            # Check availability
            if not self.database.check_availability(product_name, quantity):
                message = f"Insufficient stock for {product_name}. Available: {item.available}, Requested: {quantity}"
                logger.warning(f"⚠️ Order {order_id}: {message}")
                return False, message

            # Reserve stock first
            if not self.database.reserve_stock(product_name, quantity):
                message = f"Failed to reserve stock for {product_name}"
                logger.error(f"❌ Order {order_id}: {message}")
                return False, message

            # Fulfill order (reduce stock)
            if not self.database.fulfill_order(product_name, quantity):
                # Rollback reservation
                self.database.cancel_reservation(product_name, quantity)
                message = f"Failed to fulfill order for {product_name}"
                logger.error(f"❌ Order {order_id}: {message}")
                return False, message

            message = f"Successfully fulfilled {quantity}x {product_name}"
            logger.info(f"✅ Order {order_id}: {message}")
            return True, message

        except Exception as e:
            logger.error(f"❌ Error processing order {order_id}: {e}")
            return False, f"Internal error processing order: {str(e)}"

    def _send_order_status_update(self, order_id: str, status: str, message: str) -> None:
        """Send order status update message"""
        try:
            status_update = {
                'orderId': order_id,
                'status': status,
                'message': message,
                'timestamp': datetime.now().isoformat()
            }

            routing_key = f'order.status.{status}'

            self.channel.basic_publish(
                exchange=self.exchange_name,
                routing_key=routing_key,
                body=json.dumps(status_update),
                properties=pika.BasicProperties(
                    delivery_mode=2,  # Make message persistent
                    timestamp=int(datetime.now().timestamp()),
                    message_id=order_id
                )
            )

            logger.info(f"📤 Sent status update for order {order_id}: {status}")

        except Exception as e:
            logger.error(f"❌ Error sending status update for order {order_id}: {e}")

    async def start(self) -> None:
        """Start the inventory service"""
        logger.info("🚀 Starting Inventory Service...")

        try:
            await self.connect_to_rabbitmq()

            # Keep the service running
            await asyncio.Future()  # Run forever

        except KeyboardInterrupt:
            logger.info("🛑 Shutting down Inventory Service...")
            await self.stop()
        except Exception as e:
            logger.error(f"❌ Error starting service: {e}")
            raise

    async def stop(self) -> None:
        """Stop the inventory service"""
        if self.connection and not self.connection.is_closed:
            logger.info("🔌 Closing RabbitMQ connection...")
            self.connection.close()

# CLI Functions
def show_inventory(service: InventoryService) -> None:
    """Display current inventory"""
    inventory = service.database.get_all_inventory()

    if not inventory:
        print("📦 No inventory items found.")
        return

    print(f"\n📦 Current Inventory ({len(inventory)} items)")
    print("━" * 80)
    print(f"{'Product':<15} {'Stock':<8} {'Reserved':<10} {'Available':<10} {'ID':<5}")
    print("─" * 80)

    for item in sorted(inventory, key=lambda x: x['name']):
        print(f"{item['name']:<15} {item['stock']:<8} {item['reserved']:<10} {item['available']:<10} {item['product_id']:<5}")

    print("━" * 80)

def check_stock(service: InventoryService, product_name: str) -> None:
    """Check stock for specific product"""
    item = service.database.get_item(product_name)

    if not item:
        print(f"❌ Product '{product_name}' not found in inventory.")
        print("\n📋 Available products:")
        for inv_item in service.database.get_all_inventory():
            print(f"  • {inv_item['name']}")
        return

    print(f"\n📦 Stock Information for '{item.name}'")
    print("━" * 40)
    print(f"Product ID: {item.product_id}")
    print(f"Total Stock: {item.stock}")
    print(f"Reserved: {item.reserved}")
    print(f"Available: {item.available}")
    print("━" * 40)

async def main() -> None:
    """Main function"""
    parser = argparse.ArgumentParser(description='Inventory Service - Microservices Demo')
    parser.add_argument('--check-stock', type=str, help='Check stock for specific product')
    parser.add_argument('--show-inventory', action='store_true', help='Show all inventory')
    parser.add_argument('--start-service', action='store_true', help='Start the inventory service')
    parser.add_argument('--rabbitmq-url', default='amqp://localhost:5672', help='RabbitMQ connection URL')

    args = parser.parse_args()

    # Initialize service
    service = InventoryService(args.rabbitmq_url)

    if args.check_stock:
        check_stock(service, args.check_stock)
    elif args.show_inventory:
        show_inventory(service)
    elif args.start_service:
        await service.start()
    else:
        # Default: show help and inventory
        parser.print_help()
        print()
        show_inventory(service)

if __name__ == '__main__':
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n🛑 Inventory Service stopped.")
    except Exception as e:
        logger.error(f"❌ Fatal error: {e}")
        sys.exit(1)
