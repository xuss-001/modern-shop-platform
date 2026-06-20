import logger from "@/app/lib/logger/logs";
import {
  getOrderStatusDisplayName,
  type IOrderDB,
  isOrderRefundable,
  OrderStatus,
  type OrderType,
} from "@/app/lib/types/orders.db.types";
import type { IRefundDB } from "@/app/lib/types/refund.db.types";
import AppError from "@/app/lib/utilities/appError";
import { generateUUID } from "@/app/lib/utilities/id";
import { lang } from "@/app/lib/utilities/lang";
import { RefundTranslate } from "@/public/locales/server/Refund.Translate";

import { connectDB } from "../db/db";
import { OrderRepository } from "../repositories/order.repository";
import { RefundRepository } from "../repositories/refund.repository";

import { OrderService } from "./order.service";

export class RefundService {
  private readonly orderRepository: OrderRepository;
  private readonly orderService: OrderService;

  constructor(
    private readonly repository: RefundRepository = new RefundRepository(
      connectDB()
    ),
    orderRepository?: OrderRepository,
    orderService?: OrderService
  ) {
    this.orderRepository = orderRepository ?? new OrderRepository(connectDB());
    this.orderService = orderService ?? new OrderService();
  }

  async createRefundRequest(refundData: {
    user_id: string;
    invoice_id: string;
    reason: string;
    amount: number;
    issue?: string;
  }): Promise<IRefundDB> {
    try {
      const order = (await this.orderRepository.findByInvoiceId(
        refundData.invoice_id
      )) as IOrderDB | OrderType | null;

      if (!order) {
        throw new AppError(RefundTranslate[lang].errors.orderNotFound, 404);
      }

      if (order.user_id !== refundData.user_id) {
        throw new AppError(RefundTranslate[lang].errors.orderNotOwned, 403);
      }

      if (!isOrderRefundable(order.status as OrderStatus)) {
        const statusName = getOrderStatusDisplayName(
          order.status as OrderStatus,
          lang
        );
        const errorMessage =
          RefundTranslate[lang].errors.invalidOrderStatus.replace(
            "{currentStatus}",
            statusName
          );
        throw new AppError(errorMessage, 400);
      }

      const {payment} = (order as IOrderDB);
      if (!payment?.transaction_id) {
        throw new AppError(RefundTranslate[lang].errors.orderNotPaid, 400);
      }

      if (refundData.amount > order.total) {
        const errorMessage =
          RefundTranslate[lang].errors.refundAmountExceeded
            .replace("{requested}", refundData.amount.toFixed(2))
            .replace("{total}", order.total.toFixed(2));
        throw new AppError(errorMessage, 400);
      }

      const existingRefunds = await this.repository.findByInvoiceId(
        refundData.invoice_id
      );

      const pendingRefund = existingRefunds.find(
        (r) => r.status === "pending"
      );
      if (pendingRefund) {
        throw new AppError(
          RefundTranslate[lang].errors.duplicateRefundPending,
          409
        );
      }

      const approvedRefunds = existingRefunds.filter(
        (r) => r.status === "approved"
      );
      const totalApprovedAmount = approvedRefunds.reduce(
        (sum, r) => sum + r.amount,
        0
      );
      if (totalApprovedAmount >= order.total) {
        throw new AppError(
          RefundTranslate[lang].errors.refundAlreadyProcessed,
          400
        );
      }

      const remainingRefundable = order.total - totalApprovedAmount;
      if (refundData.amount > remainingRefundable) {
        const errorMessage =
          RefundTranslate[lang].errors.refundAmountExceeded
            .replace("{requested}", refundData.amount.toFixed(2))
            .replace("{total}", remainingRefundable.toFixed(2));
        throw new AppError(errorMessage, 400);
      }

      const newRefund: IRefundDB = {
        _id: generateUUID(),
        user_id: refundData.user_id,
        invoice_id: refundData.invoice_id,
        reason: refundData.reason,
        amount: refundData.amount,
        issue: refundData.issue || "",
        status: "pending",
        created_at: new Date(),
        updated_at: new Date(),
      };

      const refund = await this.repository.create(newRefund);
      logger.info(
        `Refund created: ${refund._id} for user: ${refundData.user_id}, invoice: ${refundData.invoice_id}`
      );

      return refund;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      logger.error("Error creating refund:", error);
      throw new AppError(RefundTranslate[lang].errors.createFailed, 500);
    }
  }

  async getUserRefunds(userId: string): Promise<IRefundDB[]> {
    try {
      const result = await this.repository.findByUserId(userId);
      return result.docs;
    } catch (error) {
      logger.error("Error fetching user refunds:", error);
      throw new AppError("Failed to fetch refunds", 500);
    }
  }

  async getRefundById(refundId: string): Promise<IRefundDB | null> {
    try {
      return await this.repository.findById(refundId);
    } catch (error) {
      logger.error("Error fetching refund:", error);
      throw new AppError("Failed to fetch refund", 500);
    }
  }

  async getRefunds(options: {
    page?: number;
    limit?: number;
    status?: string;
  }): Promise<{
    refunds: IRefundDB[];
    total: number;
    hasNext: boolean;
  }> {
    try {
      const result = await this.repository.findWithFilters({
        status: options.status,
        page: options.page || 1,
        limit: options.limit || 10,
      });

      return {
        refunds: result.docs,
        total: result.meta.total,
        hasNext: result.meta.hasNext,
      };
    } catch (error) {
      logger.error("Error fetching all refunds:", error);
      throw new AppError("Failed to fetch refunds", 500);
    }
  }

  async updateRefundStatus(
    refundId: string,
    status: string,
    notes?: string,
    _processedBy?: string
  ): Promise<IRefundDB> {
    try {
      const existingRefund = await this.repository.findById(refundId);
      if (!existingRefund) {
        throw new AppError(RefundTranslate[lang].errors.noDocumentsFound, 404);
      }

      const updatedRefund = await this.repository.updateStatus(
        refundId,
        status,
        notes
      );

      if (!updatedRefund) {
        throw new AppError(RefundTranslate[lang].errors.noDocumentsFound, 404);
      }

      if (
        status === "approved" &&
        existingRefund.status !== "approved"
      ) {
        const order = (await this.orderRepository.findByInvoiceId(
          existingRefund.invoice_id
        )) as IOrderDB | OrderType | null;

        if (order) {
          const allRefunds = await this.repository.findByInvoiceId(
            existingRefund.invoice_id
          );
          const approvedRefunds = allRefunds.filter(
            (r) => r.status === "approved"
          );
          const totalApprovedAmount = approvedRefunds.reduce(
            (sum, r) => sum + r.amount,
            0
          );

          let targetStatus: OrderStatus | null = null;
          if (totalApprovedAmount >= order.total) {
            targetStatus = OrderStatus.Refunded;
          } else if (totalApprovedAmount > 0) {
            targetStatus = OrderStatus.PartiallyRefunded;
          }

          if (targetStatus && order.status !== targetStatus) {
            try {
              await this.orderService.updateOrderStatus(
                order._id,
                targetStatus
              );
            } catch (orderError) {
              logger.error(
                `Failed to update order status after refund approval for order ${order._id}:`,
                orderError
              );
            }
          }
        }
      }

      logger.info(
        `Refund ${refundId} status updated to: ${status} by ${_processedBy}`
      );
      return updatedRefund;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      logger.error("Error updating refund status:", error);
      throw new AppError("Failed to update refund status", 500);
    }
  }

  async deleteRefund(refundId: string): Promise<void> {
    try {
      const success = await this.repository.delete(refundId);

      if (!success) {
        throw new AppError("Refund not found", 404);
      }

      logger.info(`Refund deleted: ${refundId}`);
    } catch (error) {
      logger.error("Error deleting refund:", error);
      throw new AppError("Failed to delete refund", 500);
    }
  }

  async getRefundsByInvoiceId(invoiceId: string): Promise<IRefundDB[]> {
    try {
      return await this.repository.findByInvoiceId(invoiceId);
    } catch (error) {
      logger.error("Error fetching refunds by invoice ID:", error);
      throw new AppError("Failed to fetch refunds", 500);
    }
  }

  async getPendingRefunds(): Promise<IRefundDB[]> {
    try {
      return await this.repository.findPendingRefunds();
    } catch (error) {
      logger.error("Error fetching pending refunds:", error);
      throw new AppError("Failed to fetch pending refunds", 500);
    }
  }

  async getRefundStatistics(): Promise<{
    totalRefunds: number;
    pendingRefunds: number;
    approvedRefunds: number;
    rejectedRefunds: number;
    totalRefundAmount: number;
  }> {
    try {
      return await this.repository.getRefundStatistics();
    } catch (error) {
      logger.error("Error fetching refund statistics:", error);
      throw new AppError("Failed to fetch refund statistics", 500);
    }
  }
}
