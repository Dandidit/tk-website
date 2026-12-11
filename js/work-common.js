export const API = "/api/client?action=work";
export const monthName = m => m ? new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : "";
export const FUNDS = [["epf", "EPF"], ["socso", "SOCSO"], ["eis", "EIS"], ["pcb", "PCB"]];
export function soFarText(s) {
  return [
    `Bank statements: ${s.statements}${s.bankAccounts ? ` of ${s.bankAccounts}` : ""}`,
    s.toCheck ? `${s.toCheck} file${s.toCheck === 1 ? "" : "s"} to check` : "",
    s.rejected ? `${s.rejected} rejected` : "",
    s.openTransactions ? `${s.openTransactions} transaction${s.openTransactions === 1 ? "" : "s"} unanswered` : "",
    `Report: ${s.report.toLowerCase()}`
  ].filter(Boolean);
}
