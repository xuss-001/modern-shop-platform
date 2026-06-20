import type { Knex } from "knex";

import {
  AuditSource,
  type AuditAction,
  type IAuditLogChangesDB,
} from "@/app/lib/types/audit.db.types";
import {
  canTransitionOrderStatus,
  type IOrderDB,
  type IOrderItemDB,
  type OrderStatus,
  type OrderStatusNotificationData,
  type OrderType,
} from "@/app/lib/types/orders.db.types";
import type { QueryOptionConfig } from "@/app/lib/types/queryBuilder.types";
import AppError from "@/app/lib/utilities/appError";
import { lang } from "@/app/lib/utilities/lang";
import { OrderTranslate } from "@/public/locales/server/Order.Translate";

import { connectDB } from "../db/db";
import type {
  CreateOrderDto,
  UpdateOrderDto,
  // UpdateOrderDto,
  UpdateOrderStatusDto,
} from "../dtos/order.dto";
import { OrderRepository } from "../repositories/order.repository";

import { emailService } from "./index";

export class OrderService {
  constructor(
    private readonly repository: OrderRepository = new OrderRepository(
      connectDB()
    )
  ) {}
  async createOrder(dto: CreateOrderDto, trx?: Knex.Transaction) {
    // return await this.repository.transaction(async (trx) => {
    // const order =
    return await this.repository.createOrder(dto, trx);
    // return order;
    // });
  }

  async getOrders(options: QueryOptionConfig) {
    return (await this.repository.getOrders(options)) || [];
  }

  async getOrderById(id: string) {
    const order = await this.repository.findById(id);
    if (!order) {
      throw new AppError(OrderTranslate[lang].errors.noDocumentsFound, 404);
    }
    return order;
  }
  async getLatestOrder(user_id: string) {
    const order = await this.repository.getLatestOrder(user_id);
    if (!order) {
      throw new AppError(OrderTranslate[lang].errors.noDocumentsFound, 404);
    }
    return order;
  }
  async getOrdersByUserId(user_id: string, options: QueryOptionConfig) {
    return await this.repository.findByUser(user_id, options);
  }

  private async sendStatusChangeNotification(
    fullOrder: IOrderDB | OrderType,
    oldStatus: OrderStatus,
    newStatus: OrderStatus,
    language: string
  ): Promise<void> {
    try {
      const order = fullOrder as unknown as OrderType;
      const userInfo = order.user_info;
      if (!userInfo?.email) {
        return;
      }

      const itemsCount = Array.isArray(order.items)
        ? order.items.reduce(
            (sum: number, item: IOrderItemDB) => sum + (item.quantity || 0),
            0
          )
        : 0;

      const notificationData: OrderStatusNotificationData = {
        orderId: order._id,
        invoiceId: order.invoice_id,
        userName: userInfo.name || "Customer",
        userEmail: userInfo.email,
        oldStatus,
        newStatus,
        total: order.total,
        currency: order.currency,
        itemsCount,
        language,
      };

      await emailService.sendOrderStatusNotification(notificationData);
    } catch (_error) {
      // Don't let email failure block the order update
      // Error is already logged in EmailService
    }
  }

  async updateOrderStatus(
    orderId: string,

    status: UpdateOrderStatusDto["status"]
  ) {
    const existingOrder = await this.repository.findById(orderId);
    if (!existingOrder) {
      throw new AppError(OrderTranslate[lang].errors.noDocumentsFound, 404);
    }

    const oldStatus = existingOrder.status as OrderStatus;
    const newStatus = status as OrderStatus;

    if (oldStatus !== newStatus) {
      if (!canTransitionOrderStatus(oldStatus, newStatus)) {
        const errorMessage = OrderTranslate[lang].errors.invalidStatusTransition
          .replace("{from}", oldStatus)
          .replace("{to}", newStatus);
        throw new AppError(errorMessage, 400);
      }
    }

    const order = await this.repository.updateStatus(orderId, status);
    if (!order) {
      throw new AppError(OrderTranslate[lang].errors.noDocumentsFound, 404);
    }

    if (oldStatus !== newStatus) {
      const fullOrder = (await this.repository.findById(orderId)) as IOrderDB | OrderType;
      if (fullOrder) {
        void this.sendStatusChangeNotification(fullOrder, oldStatus, newStatus, lang);
      }
    }

    return order;
  }
  async updateOrder(id: string, dto: UpdateOrderDto) {
    return await this.repository.transaction(async (trx) => {
      let existingOrder: IOrderDB | OrderType | null = null;
      let oldStatus: OrderStatus | null = null;
      let newStatus: OrderStatus | null = null;

      if (dto.status !== undefined) {
        existingOrder = await this.repository.findById(id);
        if (!existingOrder) {
          throw new AppError(OrderTranslate[lang].errors.noDocumentsFound, 404);
        }

        oldStatus = existingOrder.status as OrderStatus;
        newStatus = dto.status as OrderStatus;

        if (oldStatus !== newStatus) {
          if (!canTransitionOrderStatus(oldStatus, newStatus)) {
            const errorMessage = OrderTranslate[lang].errors.invalidStatusTransition
              .replace("{from}", oldStatus)
              .replace("{to}", newStatus);
            throw new AppError(errorMessage, 400);
          }
        }
      }

      const order = await this.repository.updateDetails(id, dto, trx);
      if (!order) {
        throw new AppError(OrderTranslate[lang].errors.noDocumentsFound, 404);
      }

      if (oldStatus !== null && newStatus !== null && oldStatus !== newStatus) {
        const fullOrder = (await this.repository.findById(id)) as IOrderDB | OrderType;
        if (fullOrder) {
          void this.sendStatusChangeNotification(fullOrder, oldStatus, newStatus, lang);
        }
      }

      return order;
    });
  }

  async deleteOrder(id: string) {
    return await this.repository.delete(id);
  }
  async createAuditLog(
    action: AuditAction,
    entityId: string,
    actor: string,
    changes: Omit<IAuditLogChangesDB, "_id" | "created_at" | "audit_log_id">[],
    context: Record<string, any>,
    source: AuditSource = AuditSource.WEB,
    trx?: Knex.Transaction
  ) {
    await this.repository.logAction(
      action,
      entityId,
      actor,
      changes,
      context,
      // logs.ipAddress,
      // logs.userAgent,
      source, // Add source to LogsTypeDto
      trx
    );
  }
}
