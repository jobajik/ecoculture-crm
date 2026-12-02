import { STORAGE_STATUS_LABELS, type StorageStatus } from "@/lib/shelfLife";
import clsx from "clsx";
import Icon, { type IconName } from "./Icon";

const STYLES: Record<StorageStatus, string> = {
  ok: "bg-status-good/10 text-status-good-ink",
  warning: "bg-status-warning/20 text-status-warning-ink",
  critical: "bg-status-critical/10 text-status-critical-ink",
  depleted: "bg-ink-muted/10 text-ink-muted",
};

// Значки линией, а не символы «⚠ ⛔»: символы на телефоне рисуются цветной картинкой и у каждого телефона своей.
const ICONS: Record<StorageStatus, IconName | null> = {
  ok: "check",
  warning: "alert",
  critical: "stop",
  depleted: null,
};

export default function StorageStatusBadge({ status }: { status: StorageStatus }) {
  const icon = ICONS[status];
  return (
    <span className={clsx("badge", STYLES[status])}>
      {icon ? <Icon name={icon} className="w-3 h-3" /> : <span aria-hidden>—</span>}
      {STORAGE_STATUS_LABELS[status]}
    </span>
  );
}
