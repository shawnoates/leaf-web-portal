import type { Metadata } from "next";
import OrdersClient from "./OrdersClient";

export const metadata: Metadata = {
  title: "Orders · Leaf admin",
  robots: { index: false, follow: false, nocache: true },
};

/** /admin/orders: every moment and gift order across parties, for Leaf admins (is_admin). */
export default function AdminOrdersPage() {
  return <OrdersClient />;
}
