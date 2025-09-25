#!/usr/bin/env python3

import asyncio
import json
import logging

import sys
import argparse
import requests
from datetime import datetime
from typing import Dict, List, Optional
from retry import retry

import pika  # type: ignore
from pika.adapters.asyncio_connection import AsyncioConnection  # type: ignore
from pika.exchange_type import ExchangeType  # type: ignore

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler('inventory-service.log')
    ]
)

logger = logging.getLogger(__name__)

class DataServiceClient:
    """Client for communicating with data-service API"""

    def __init__(self, base_url: str = "http://localhost:3002"):
        self.base_url = base_url
        self.session = requests.Session()
        # Set default timeout for requests
        self.timeout = 5

    def get_inventory_item(self, product_name: str) -> Optional[Dict]:
        """Get inventory item by product name"""
        try:
            response = self.session.get(f"{self.base_url}/inventory/{product_name}", timeout=self.timeout)
            if response.status_code == 404:
                return None
            response.raise_for_status()
            return response.json()['item']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error fetching inventory item {product_name}: {e}")
            return None

    def check_availability(self, product_name: str, quantity: int) -> bool:
        """Check if product is available in requested quantity"""
        try:
            response = self.session.post(
                f"{self.base_url}/inventory/{product_name}/check",
                json={'quantity': quantity},
                timeout=self.timeout
            )
            response.raise_for_status()
            return response.json()['available']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error checking availability for {product_name}: {e}")
            return False

    def reserve_stock(self, product_name: str, quantity: int) -> bool:
        """Reserve stock for an order"""
        try:
            response = self.session.post(
                f"{self.base_url}/inventory/{product_name}/reserve",
                json={'quantity': quantity},
                timeout=self.timeout
            )
            response.raise_for_status()
            return response.json()['success']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error reserving stock for {product_name}: {e}")
            return False

    def fulfill_order(self, product_name: str, quantity: int) -> bool:
        """Fulfill order by reducing stock and reserved quantities"""
        try:
            response = self.session.post(
                f"{self.base_url}/inventory/{product_name}/fulfill",
                json={'quantity': quantity},
                timeout=self.timeout
            )
            response.raise_for_status()
            return response.json()['success']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error fulfilling order for {product_name}: {e}")
            return False

    def cancel_reservation(self, product_name: str, quantity: int) -> bool:
        """Cancel reservation and return stock to available"""
        try:
            response = self.session.delete(
                f"{self.base_url}/inventory/{product_name}/reserve",
                json={'quantity': quantity},
                timeout=self.timeout
            )
            response.raise_for_status()
            return response.json()['success']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error cancelling reservation for {product_name}: {e}")
            return False

    def get_all_inventory(self) -> List[Dict]:
        """Get all inventory items"""
        try:
            response = self.session.get(f"{self.base_url}/inventory", timeout=self.timeout)
            response.raise_for_status()
            return response.json()['inventory']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error fetching all inventory: {e}")
            return []

    def update_inventory(self, product_name: str, quantity: int, reserved: int) -> bool:
        """Update inventory for a product"""
        try:
            response = self.session.put(
                f"{self.base_url}/inventory/{product_name}",
                json={'quantity': quantity, 'reservedQuantity': reserved},
                timeout=self.timeout
            )
            response.raise_for_status()
            return response.json()['success']
        except requests.exceptions.RequestException as e:
            logger.error(f"Error updating inventory for {product_name}: {e}")
            return False

async def wait_for_data_service(base_url: str = "http://localhost:3002", max_attempts: int = 10, interval_seconds: int = 10):
    """Wait for data service to become available"""
    print("🔍 Checking data service connection...")

    for attempt in range(1, max_attempts + 1):
        try:
            response = requests.get(f"{base_url}/health", timeout=5)
            if response.status_code == 200:
                print("✅ Data service is healthy")
                return
        except requests.exceptions.RequestException:
            pass

        print(f"⏳ Attempt {attempt}/{max_attempts}: Data service not ready, waiting {interval_seconds} seconds...")

        if attempt == max_attempts:
            print("❌ Data service failed to become healthy after maximum attempts")
            raise Exception("Data service not available")

        await asyncio.sleep(interval_seconds)

class InventoryService:
    """Inventory management service with RabbitMQ integration"""

    def __init__(self, rabbitmq_url: str = 'amqp://admin:admin123@localhost:5672'):
        self.rabbitmq_url = rabbitmq_url
        self.connection = None
        self.channel = None
        self.data_client = DataServiceClient()
        self._inventory_lock = asyncio.Lock()

        self.exchange_name = 'orders.exchange'
        self.order_created_queue = 'order.created'
        self.order_status_queue = 'order.status.updates'

    async def connect_to_rabbitmq(self):
        """Connect to RabbitMQ"""
        try:
            logger.info("🔌 Connecting to RabbitMQ...")

            parameters = pika.URLParameters(self.rabbitmq_url)
            self.connection = AsyncioConnection(
                parameters,
                on_open_callback=self._on_connection_open,
                on_open_error_callback=self._on_connection_open_error,
                on_close_callback=self._on_connection_closed
            )
        except Exception as e:
            logger.error(f"❌ Failed to connect to RabbitMQ: {e}")
            raise

    def _on_connection_open(self, connection):
        """Called when connection is opened"""
        logger.info("✅ RabbitMQ connection opened")
        connection.channel(on_open_callback=self._on_channel_open)

    def _on_connection_open_error(self, connection, err):
        """Called when connection fails to open"""
        logger.error(f"❌ RabbitMQ connection failed: {err}")

    def _on_connection_closed(self, connection, reason):
        """Called when connection is closed"""
        logger.warning(f"🔌 RabbitMQ connection closed: {reason}")
        self.connection = None
        self.channel = None

    def _on_channel_open(self, channel):
        """Called when channel is opened"""
        logger.info("📡 RabbitMQ channel opened")
        self.channel = channel
        channel.add_on_close_callback(self._on_channel_closed)
        self._setup_exchange(channel)

    def _on_channel_closed(self, channel, reason):
        """Called when channel is closed"""
        logger.warning(f"📡 RabbitMQ channel closed: {reason}")
        self.channel = None

    def _setup_exchange(self, channel):
        """Setup exchange and queues"""
        channel.exchange_declare(
            exchange=self.exchange_name,
            exchange_type=ExchangeType.topic,
            durable=True,
            callback=self._on_exchange_declare
        )

    def _on_exchange_declare(self, method):
        """Called when exchange is declared"""
        logger.info("📢 Exchange declared")

        if self.channel:
            self.channel.queue_declare(
            queue=self.order_created_queue,
            durable=True,
            callback=self._on_order_created_queue_declare
        )

    def _on_order_created_queue_declare(self, method):
        """Called when order created queue is declared"""
        if self.channel:
            self.channel.queue_bind(
            exchange=self.exchange_name,
            queue=self.order_created_queue,
            routing_key='order.created',
            callback=self._on_order_created_queue_bind
        )

    def _on_order_created_queue_bind(self, method):
        """Called when order created queue is bound"""
        logger.info("📥 Subscribed to order created events")

        if self.channel:
            self.channel.queue_declare(
            queue=self.order_status_queue,
            durable=True,
            callback=self._on_order_status_queue_declare
        )

    def _on_order_status_queue_declare(self, method):
        """Called when order status queue is declared"""
        if self.channel:
            self.channel.basic_consume(
            queue=self.order_created_queue,
            on_message_callback=self._on_order_created_message
        )

        logger.info("👂 Ready to process inventory orders")

    async def _on_order_created_message(self, channel, method, properties, body) -> None:
        """Handle order created message"""
        try:
            message = json.loads(body.decode('utf-8'))
            order_id = message.get('orderId')
            product_name = message.get('productName')
            quantity = message.get('quantity')

            logger.info(f"📥 Processing order {order_id}: {quantity}x {product_name}")

            success, status_message = await self._process_order_with_retry(order_id, product_name, quantity)

            status = 'fulfilled' if success else 'failed'
            self._send_order_status_update(order_id, status, status_message)

            channel.basic_ack(delivery_tag=method.delivery_tag)

        except Exception as e:
            logger.error(f"❌ Error processing order created message: {e}")
            channel.basic_nack(delivery_tag=method.delivery_tag, requeue=True)

    @retry(tries=3, delay=1, logger=logger)
    async def _process_order_with_retry(self, order_id: str, product_name: str, quantity: int) -> tuple[bool, str]:
        """Process order with retry mechanism for handling transient failures"""
        async with self._inventory_lock:
            return self._process_order(order_id, product_name, quantity)


    def _process_order(self, order_id: str, product_name: str, quantity: int) -> tuple[bool, str]:
        """Process order fulfillment"""
        item = self.data_client.get_inventory_item(product_name)
        if not item:
            message = f"Product '{product_name}' not found in inventory"
            logger.warning(f"⚠️ Order {order_id}: {message}")
            return False, message

        available = item['quantity'] - item['reservedQuantity']
        if available < quantity:
            message = f"Insufficient stock for {product_name}. Available: {available}, Requested: {quantity}"
            logger.warning(f"⚠️ Order {order_id}: {message}")
            return False, message

        logger.info(f"🔄 Order {order_id}: Availability confirmed for {quantity}x {product_name}")

        new_reserved_quantity = item['reservedQuantity'] + quantity
        if not self.data_client.update_inventory(product_name, item['quantity'], new_reserved_quantity):
            message = f"Failed to reserve stock for {product_name}"
            logger.error(f"❌ Order {order_id}: {message}")
            return False, message

        if not self.data_client.fulfill_order(product_name, quantity):
            self.data_client.cancel_reservation(product_name, quantity)
            message = f"Failed to fulfill order for {product_name}"
            logger.error(f"❌ Order {order_id}: {message}")
            return False, message

        message = f"Successfully fulfilled {quantity}x {product_name}"
        logger.info(f"✅ Order {order_id}: {message}")
        return True, message


    def _send_order_status_update(self, order_id: str, status: str, message: str) -> None:
        """Send order status update via RabbitMQ"""
        try:
            if not self.channel:
                logger.error("❌ No RabbitMQ channel available for status update")
                return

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
                    delivery_mode=2,
                    timestamp=int(datetime.now().timestamp()),
                    message_id=order_id
                )
            )

            logger.info(f"📤 Sent status update for order {order_id}: {status}")

        except Exception as e:
            logger.error(f"❌ Error sending status update for order {order_id}: {e}")

    async def start(self):
        """Start the inventory service"""
        logger.info("🚀 Starting Inventory Service...")

        await self.connect_to_rabbitmq()

        try:
            await asyncio.Future()
        except KeyboardInterrupt:
            logger.info("⏹️ Inventory service stopped by user")
        finally:
            await self.stop()

    async def stop(self):
        """Stop the inventory service"""
        logger.info("🛑 Stopping Inventory Service...")

        if self.connection and not self.connection.is_closed:
            self.connection.close()

def show_inventory():
    """Show current inventory status"""
    client = DataServiceClient()
    inventory = client.get_all_inventory()

    print("\n📦 Current Inventory Status:")
    print("=" * 80)

    if not inventory:
        print("No inventory items found or service unavailable")
        return

    for item in inventory:
        available = item['quantity'] - item['reservedQuantity']
        print(f"🔹 {item['productName']:<15} | Stock: {item['quantity']:<3} | Reserved: {item['reservedQuantity']:<3} | Available: {available:<3} | Price: ${item['price']:.2f}")

def check_stock(product_name: str):
    """Check stock for a specific product"""
    client = DataServiceClient()
    item = client.get_inventory_item(product_name)

    if not item:
        print(f"❌ Product '{product_name}' not found")
        return

    available = item['quantity'] - item['reservedQuantity']
    print(f"\n📊 Stock Status for {product_name}:")
    print(f"   Total Stock: {item['quantity']}")
    print(f"   Reserved: {item['reservedQuantity']}")
    print(f"   Available: {available}")
    print(f"   Price: ${item['price']:.2f}")

async def main():
    """Main function"""
    parser = argparse.ArgumentParser(description='Inventory Service')
    parser.add_argument('--start-service', action='store_true', help='Start the inventory service')
    parser.add_argument('--show-inventory', action='store_true', help='Show current inventory')
    parser.add_argument('--check-stock', type=str, help='Check stock for specific product')

    args = parser.parse_args()

    if args.show_inventory:
        show_inventory()
    elif args.check_stock:
        check_stock(args.check_stock)
    elif args.start_service:
        # Wait for data service to be available before starting
        await wait_for_data_service()

        service = InventoryService()
        await service.start()
    else:
        parser.print_help()

if __name__ == "__main__":
    asyncio.run(main())
