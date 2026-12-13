export const TASK_STATUS_ORDER = ["todo", "ongoing", "complete"];

export function normalizeTaskStatus(status) {
  if (status === "stopped") return "todo";
  return TASK_STATUS_ORDER.includes(status) ? status : "todo";
}
