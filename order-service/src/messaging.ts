import * as amqp from "amqplib";
import { OrderCreatedEvent, OrderStatusUpdateEvent } from "./models";

export class OrderMessaging {
  private connection: any = null;
  private channel: any = null;
  private readonly rabbitMqUrl: string;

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

            console.log(
              `📥 Received status update for order ${event.orderId}: ${event.status}`,
            );

            // Process the message
            await onMessage(event);

            // Acknowledge the message
            this.channel.ack(msg);
          } catch (error) {
            console.error("❌ Error processing order status update:", error);
            // Reject and requeue the message for retry
            this.channel.nack(msg, false, true);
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
