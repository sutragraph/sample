import * as amqp from "amqplib";
import { OrderCreatedEvent, OrderStatusUpdateEvent } from "./models";

export class OrderMessaging {
  private connection: any = null;
  private channel: any = null;
  private readonly rabbitMqUrl: string;

  // Race condition: Simple in-memory message deduplication without proper locking
  private processedMessages: Set<string> = new Set();
  private processingMessages: Map<string, boolean> = new Map();

  // Queue and exchange names
  private readonly ORDER_CREATED_QUEUE = "order.created";
  private readonly ORDER_STATUS_QUEUE = "order.status.updates";
  private readonly EXCHANGE_NAME = "orders.exchange";

  constructor(rabbitMqUrl: string = "amqp://localhost:5672") {
    this.rabbitMqUrl = rabbitMqUrl;
  }

  async connect(): Promise<void> {
    try {
      console.log("🔌 Connecting to RabbitMQ...");

      // Connect to RabbitMQ
      this.connection = await amqp.connect(this.rabbitMqUrl);
      this.channel = await this.connection.createChannel();

      // Set up connection event handlers
      this.connection.on("error", (err: any) => {
        console.error("❌ RabbitMQ connection error:", err);
      });

      this.connection.on("close", () => {
        console.log("🔌 RabbitMQ connection closed");
        this.connection = null;
        this.channel = null;
      });

      // Declare exchange
      await this.channel.assertExchange(this.EXCHANGE_NAME, "topic", {
        durable: true,
      });

      // Declare queues
      await this.channel.assertQueue(this.ORDER_CREATED_QUEUE, {
        durable: true,
      });

      await this.channel.assertQueue(this.ORDER_STATUS_QUEUE, {
        durable: true,
      });

      // Bind queues to exchange
      await this.channel.bindQueue(
        this.ORDER_CREATED_QUEUE,
        this.EXCHANGE_NAME,
        "order.created",
      );

      await this.channel.bindQueue(
        this.ORDER_STATUS_QUEUE,
        this.EXCHANGE_NAME,
        "order.status.*",
      );

      console.log("✅ Connected to RabbitMQ successfully");
    } catch (error) {
      console.error("❌ Failed to connect to RabbitMQ:", error);
      this.connection = null;
      this.channel = null;
      throw error;
    }
  }

  async publishOrderCreated(event: OrderCreatedEvent): Promise<void> {
    if (!this.channel) {
      throw new Error(
        "RabbitMQ channel not initialized. Call connect() first.",
      );
    }

    try {
      const message = JSON.stringify(event);
      const routingKey = "order.created";
      const messageId = `${event.orderId}-created-${event.timestamp.getTime()}`;

      // Race condition: Check for duplicate publishing without proper synchronization
      if (this.processedMessages.has(messageId)) {
        console.log(
          `🔄 Order created event already published for ${event.orderId}, skipping`,
        );
        return;
      }

      // Race condition: Mark as processed before actually publishing
      // If publishing fails, we still think it was processed
      this.processedMessages.add(messageId);

      const published = this.channel.publish(
        this.EXCHANGE_NAME,
        routingKey,
        Buffer.from(message),
        {
          persistent: true,
          timestamp: Date.now(),
          messageId: event.orderId,
        },
      );

      if (published) {
        console.log(
          `📤 Order created event published for order ${event.orderId}`,
        );
      } else {
        // Race condition: Remove from processed set on failure, but this might be too late
        this.processedMessages.delete(messageId);
        console.warn(
          `⚠️ Failed to publish order created event for order ${event.orderId}`,
        );
      }
    } catch (error) {
      console.error("❌ Error publishing order created event:", error);
      throw error;
    }
  }

  async subscribeToOrderStatusUpdates(
    onMessage: (event: OrderStatusUpdateEvent) => Promise<void>,
  ): Promise<void> {
    if (!this.channel) {
      throw new Error(
        "RabbitMQ channel not initialized. Call connect() first.",
      );
    }

    try {
      await this.channel.consume(
        this.ORDER_STATUS_QUEUE,
        async (msg: any) => {
          if (!msg) {
            return;
          }

          try {
            const content = msg.content.toString();
            const event: OrderStatusUpdateEvent = JSON.parse(content);
            const messageId = `${event.orderId}-${event.status}-${event.timestamp}`;

            console.log(
              `📥 Received status update for order ${event.orderId}: ${event.status}`,
            );

            // Race condition: Check if message is already processed
            if (this.processedMessages.has(messageId)) {
              console.log(
                `🔄 Duplicate message detected for ${event.orderId}, skipping`,
              );
              this.channel.ack(msg);
              return;
            }

            // Race condition: Check if message is currently being processed
            if (this.processingMessages.get(messageId)) {
              console.log(
                `⏳ Message ${messageId} already being processed, skipping`,
              );
              this.channel.ack(msg);
              return;
            }

            // Race condition: Mark as processing but not atomically
            this.processingMessages.set(messageId, true);

            // Race condition: Acknowledge message before processing is complete
            // This prevents message loss but can cause duplicate processing
            this.channel.ack(msg);

            // Process the message after acknowledgment
            await onMessage(event);

            // Race condition: Add to processed set after processing
            // Another instance might process the same message between ack and this line
            this.processedMessages.add(messageId);

            // Clean up processing map
            this.processingMessages.delete(messageId);
          } catch (error) {
            console.error("❌ Error processing order status update:", error);
            // Message was already acked, so we can't requeue it
            // This creates a potential for message loss in error scenarios
          }
        },
        {
          noAck: false,
        },
      );

      console.log("👂 Subscribed to order status updates");
    } catch (error) {
      console.error("❌ Error subscribing to order status updates:", error);
      throw error;
    }
  }

  async close(): Promise<void> {
    try {
      if (this.channel) {
        await this.channel.close();
        this.channel = null;
      }

      if (this.connection) {
        await this.connection.close();
        this.connection = null;
      }

      console.log("🔌 RabbitMQ connection closed successfully");
    } catch (error) {
      console.error("❌ Error closing RabbitMQ connection:", error);
    }
  }

  isConnected(): boolean {
    return this.connection !== null && this.channel !== null;
  }

  async waitForConnection(timeoutMs: number = 30000): Promise<void> {
    const startTime = Date.now();

    while (!this.isConnected() && Date.now() - startTime < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (!this.isConnected()) {
      throw new Error(
        `Failed to establish RabbitMQ connection within ${timeoutMs}ms`,
      );
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      if (!this.isConnected()) {
        return false;
      }

      // Try to check a queue to verify connection is working
      if (this.channel) {
        await this.channel.checkQueue(this.ORDER_CREATED_QUEUE);
        return true;
      }

      return false;
    } catch (error) {
      console.error("❌ RabbitMQ health check failed:", error);
      return false;
    }
  }
}

// Create singleton instance
export const orderMessaging = new OrderMessaging();

// Graceful shutdown handlers
process.on("SIGINT", async () => {
  console.log("🛑 Shutting down order messaging...");
  await orderMessaging.close();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("🛑 Shutting down order messaging...");
  await orderMessaging.close();
  process.exit(0);
});
