import * as XLSX from "xlsx";
import { api } from "@/lib/api";

export async function exportListi() {
  const [wishlist, cycles, expenses] = await Promise.all([
    api.get<any[]>("/api/wishlist"),
    api.get<any[]>("/api/cycles"),
    api.get<any[]>("/api/expenses"),
  ]);

  // Sheet 1 — Wishlist
  const wishlistRows = wishlist.map((i) => ({
    Name: i.name,
    Emoji: i.emoji,
    Category: i.category,
    "Price (KES)": Number(i.price),
    Priority: i.priority,
    Status: i.status,
    "Target Date": i.target_date ?? "",
    "Added On": new Date(i.created_at).toLocaleDateString("en-KE"),
  }));

  // Sheet 2 — Payday History
  const historyRows = cycles.map((c: any) => {
    const allocs = c.cycle_allocations ?? [];
    const items = allocs.map((a: any) => a.wishlist_items?.name).filter(Boolean).join(", ");
    const spent = allocs.reduce((sum: number, a: any) => sum + Number(a.wishlist_items?.price ?? 0), 0);
    return {
      Month: c.cycle_month,
      "Salary (KES)": Number(c.salary_amount),
      "Deductions (KES)": Number(c.total_deductions),
      "Savings (KES)": Number(c.savings_amount),
      "Discretionary (KES)": Number(c.discretionary_balance),
      "Items Funded": allocs.length,
      "Spent (KES)": spent,
      "Items": items,
      Date: new Date(c.created_at).toLocaleDateString("en-KE"),
    };
  });

  // Sheet 3 — Fixed Expenses
  const expenseRows = expenses.map((e) => ({
    Name: e.name,
    "Amount (KES)": Number(e.amount),
    Type: e.is_savings ? "Savings Lock" : "Expense",
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wishlistRows), "Wishlist");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(historyRows.length ? historyRows : [{ Note: "No payday cycles yet" }]), "Payday History");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expenseRows.length ? expenseRows : [{ Note: "No expenses yet" }]), "Fixed Expenses");

  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `listi-export-${date}.xlsx`);
}
