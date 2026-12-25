import { manualTransitions, ORDER_STATUS_LABEL, type OrderStatus, type OrderActor } from "@/domain/order-state";
import { vendorOrderAction } from "@/app/actions/seller";
import { adminOrderAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";

const VERB: Partial<Record<OrderStatus, string>> = {
  PAID: "Mark bank payment received",
  CONFIRMED: "Confirm order",
  PROCESSING: "Start processing",
  READY_TO_SHIP: "Ready to ship",
  SHIPPED: "Mark shipped",
  DELIVERED: "Mark delivered",
  CANCELLED: "Cancel order",
  REFUND_REQUESTED: "Issue refund request",
  RETURNED: "Confirm return received",
  COMPLETED: "Mark completed",
};

/** Transition buttons for a vendor order, driven by the shared state machine. */
export function VendorOrderActions({ id, status, deliveryMethod, paymentMethod, as = "SELLER" }: { id: string; status: OrderStatus; deliveryMethod: string; paymentMethod: string; as?: OrderActor }) {
  const action = as === "ADMIN" ? adminOrderAction : vendorOrderAction;
  const next = manualTransitions(status, as, paymentMethod);
  if (!next.length)
    return (
      <p className="text-sm text-ink-3">
        {status === "DISPUTED" ? "This order is in dispute. Its status changes when the dispute is resolved." : status === "REFUND_REQUESTED" ? "Waiting for a decision on the refund." : "No actions available."}
      </p>
    );
  return (
    <div className="space-y-3">
      {next.map((to) =>
        to === "SHIPPED" && deliveryMethod !== "COLLECTION" ? (
          <SimpleForm
            key={to}
            action={action}
            hidden={{ vendorOrderId: id, to }}
            submit="Mark shipped"
            fields={[
              { name: "carrier", label: "Courier", type: "select", options: ["TCS", "Leopards", "M&P", "Trax", "PostEx", "Pakistan Post", "Other"], required: true },
              { name: "trackingNumber", label: "Tracking number", required: true },
            ]}
          />
        ) : (
          <ActionButton key={to} action={action} fields={{ vendorOrderId: id, to }} variant={to === "CANCELLED" ? "outline" : "primary"} size="md" confirm={`${VERB[to] ?? ORDER_STATUS_LABEL[to]}?`}>
            {VERB[to] ?? ORDER_STATUS_LABEL[to]}
          </ActionButton>
        ),
      )}
    </div>
  );
}
