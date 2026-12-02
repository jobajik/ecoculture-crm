import Link from "next/link";
import { getServerSession } from "next-auth";
import BatchReceiveForm from "@/components/BatchReceiveForm";
import BatchImportForm from "@/components/BatchImportForm";
import { listVarietiesByType } from "@/lib/repo/varieties";
import { listBatches } from "@/lib/repo/batches";
import { authOptions } from "@/lib/auth";
import {
  FLOWER_TYPE_LABELS,
  farmLabel,
  flowerTypesForFarm,
  formatGrade,
  getFarmFor,
  gradeColumnLabelFor,
} from "@/lib/constants";
import { localDayKey } from "@/lib/timezone";
import { likelyDuplicates } from "@/lib/batchFix";
import { receivedOn } from "@/lib/receivedToday";

import PageHeader from "@/components/PageHeader";
import Section from "@/components/Section";
import { WAREHOUSE_TABS } from "../tabs";

export const dynamic = "force-dynamic";

export default async function ReceivePage() {
  const session = await getServerSession(authOptions);
  const farm = session?.user?.role === "warehouse" ? session.user.farm ?? null : null;

  const [varieties, batches] = await Promise.all([listVarietiesByType(), listBatches()]);
  // Зав. складом принимает только цветок своего производства.
  const allowedTypes = flowerTypesForFarm(farm);
  // «Сегодня» — по Алматы с сервера, а не по часам браузера (грабли 1.18).
  const today = localDayKey();

  const own = batches.filter((b) => !farm || getFarmFor(b.flowerType) === farm);
  const todayBatches = receivedOn(own, today);
  const duplicates = likelyDuplicates(own);
  const todayTotal = todayBatches.reduce((s, b) => s + b.quantityIn, 0);
  const dupCount = todayBatches.filter((b) => duplicates.has(b.batchId)).length;
  const nf = (n: number) => n.toLocaleString("ru-RU");

  return (
    <div>
      <PageHeader
        area="stock"
        title={`Приёмка с производства${farm ? ` · ${farmLabel(farm)}` : ""}`}
        icon="upload"
        tabs={WAREHOUSE_TABS}
      />

      {/* Форма слева, «Принято сегодня» справа (новый вид, 19.10.2026): видно, что уже приняли, не уходя от формы. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_400px] items-start">
        <div className="space-y-4 min-w-0">
          <Section tone="stock" icon="upload" title="Одна партия" className="!mb-0">
            <BatchReceiveForm varieties={varieties} allowedTypes={allowedTypes} today={today} />
          </Section>
          <BatchImportForm />
        </div>

      <Section
        tone="stock"
        icon="list"
        title="Принято сегодня"
        aside={
          todayBatches.length > 0 && (
            <span className="text-sm text-ink-secondary">
              {todayBatches.length} парт. · {nf(todayTotal)} шт.
            </span>
          )
        }
        flush
        className="!mb-0 xl:sticky xl:top-4"
      >
        {todayBatches.length === 0 ? (
          <p className="px-4 sm:px-5 pb-5 text-sm text-ink-muted">Сегодня ещё ничего не принимали.</p>
        ) : (
          <>
            {dupCount > 0 && (
              <p className="mx-4 sm:mx-5 mb-3 text-sm text-status-warning-ink bg-status-warning/10 rounded-lg px-3 py-2">
                Похоже на повтор приёмки: {dupCount}.{" "}
                <Link href="/warehouse/batches" className="underline">
                  Исправить в «Партиях»
                </Link>
              </p>
            )}
            <div className="table-scroll table-cards border-t border-line-hairline">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-ink-secondary border-b border-line-hairline">
                    <th className="px-4 py-2.5 font-medium">Сорт</th>
                    <th className="px-3 py-2.5 font-medium">
                      {gradeColumnLabelFor(todayBatches.map((b) => b.flowerType))}
                    </th>
                    <th className="px-3 py-2.5 font-medium text-right">Шт.</th>
                  </tr>
                </thead>
                <tbody>
                  {todayBatches.map((b) => (
                    <tr key={b.batchId} className="border-b border-line-hairline last:border-0">
                      <td className="px-4 py-2">
                        {FLOWER_TYPE_LABELS[b.flowerType]} {b.variety}
                        {duplicates.has(b.batchId) && (
                          <div className="text-xs font-normal text-status-warning-ink">похоже на повтор</div>
                        )}
                      </td>
                      <td data-label={gradeColumnLabelFor([b.flowerType])} className="px-3 py-2">
                        {formatGrade(b.grade)}
                      </td>
                      <td data-label="Шт." className="px-3 py-2 text-right tabular-nums font-medium">
                        {nf(b.quantityIn)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
      </div>
    </div>
  );
}
