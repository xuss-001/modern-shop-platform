export const RefundTranslate = {
  en: {
    errors: {
      noDocumentsFound: "No documents found",
      orderNotFound: "Order not found for the provided invoice ID.",
      orderNotOwned: "You are not authorized to request a refund for this order.",
      invalidOrderStatus:
        "Refunds are not available for orders with status '{currentStatus}'. Only delivered, completed, and shipped orders are eligible.",
      orderNotPaid: "This order has not been paid yet. Refund is not available.",
      refundAmountExceeded:
        "Requested refund amount ({requested}) exceeds order total ({total}).",
      duplicateRefundPending:
        "A refund request is already pending for this order. Please wait for it to be processed.",
      refundAlreadyProcessed:
        "This order has already been fully refunded or is in the process of being refunded.",
      createFailed: "Failed to create refund request. Please try again later.",
    },
  },
  uk: {
    errors: {
      noDocumentsFound: "Документи не знайдено",
      orderNotFound: "Замовлення за вказаним номером інвойсу не знайдено.",
      orderNotOwned: "Ви не маєте права запитувати повернення для цього замовлення.",
      invalidOrderStatus:
        "Повернення недоступне для замовлень зі статусом '{currentStatus}'. Доступно тільки для доставлених, завершених та відправлених замовлень.",
      orderNotPaid: "Це замовлення ще не оплачено. Повернення недоступне.",
      refundAmountExceeded:
        "Запитувана сума повернення ({requested}) перевищує загальну суму замовлення ({total}).",
      duplicateRefundPending:
        "Для цього замовлення вже є запит на повернення, що очікує обробки. Будь ласка, зачекайте.",
      refundAlreadyProcessed:
        "Для цього замовлення вже виконано повне повернення або воно в процесі повернення.",
      createFailed:
        "Не вдалося створити запит на повернення. Будь ласка, спробуйте пізніше.",
    },
  },
};
