# Payment integration

The implemented checkout mode is pay at the venue. An authorized owner can record money already collected and, where a full offline payment was returned, record one refund using an external reference and a reason. A refund record preserves the original payment and invoice. The customer invoice is an INR booking document produced from a durable pricing snapshot.

Online gateway work remains pending. The Razorpay integration needs backend-owned orders, captured-payment reconciliation, signature verification over raw webhook bytes, deduplication, and transactionally confirmed reservations. Late captures require a separate reconciliation and refund process. No Razorpay or UPI credentials are requested by the current application.
