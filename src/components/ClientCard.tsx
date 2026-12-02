"use client";

import { PhoneInput } from "@/components/PhoneInput";
import Section from "./Section";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CLIENT_SOURCES,
  CLIENT_TYPES,
  KASPI_METHOD,
  PAYMENT_METHODS,
  PAYMENT_TERMS,
  RETAIL_LABELS,
  RETAIL_ORDER,
} from "@/lib/constants";
import { KaspiFields } from "./ClientPicker";
import { updateClientAction } from "@/app/clients/actions";
import { unwrap } from "@/lib/actionResult";

export interface ClientCardValues {
  name: string;
  city: string;
  shopName: string;
  clientType: string;
  contactPerson: string;
  phone: string;
  messenger: string;
  address: string;
  paymentTerms: string;
  paymentMethod: string;
  kaspiPay1: string;
  kaspiPay2: string;
  /** Направление розницы, если это наш магазин. Меняет только РОП. */
  retail: string;
  source: string;
  note: string;
}

/**
 * Анкета клиента: смотреть и править.
 *
 * По умолчанию — режим просмотра: карточку открывают, чтобы посмотреть, кому
 * звонить и куда везти, а не чтобы править. Поля ввода на каждом заходе
 * провоцируют случайные изменения, которые никто не заметит.
 *
 * Правит свой менеджер, РОП и админ — кто именно, решает сервер; сюда приходит
 * готовый ответ `canEdit`.
 */
export default function ClientCard({
  clientId,
  values,
  canEdit,
  managerName,
  canSetRetail = false,
  startEditing = false,
}: {
  clientId: string;
  values: ClientCardValues;
  canEdit: boolean;
  managerName: string;
  /** Открыть сразу в режиме правки («Действия → Изменить анкету» на карточке клиента). */
  startEditing?: boolean;
  /** Отмечать карточку нашим магазином и менять направление может только РОП. */
  canSetRetail?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(startEditing && canEdit);
  const [form, setForm] = useState<ClientCardValues>(values);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      try {
        unwrap(await updateClientAction(clientId, form));
        setEditing(false);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось сохранить");
      }
    });
  }

  if (!editing) {
    const rows: [string, string][] = [
      ["Город", values.city],
      ["Магазин / точка", values.shopName],
      ["Тип точки", values.clientType],
      ["Контактное лицо", values.contactPerson],
      ["Телефон", values.phone],
      ["WhatsApp / Instagram", values.messenger],
      ["Адрес доставки", values.address],
      ["Условия оплаты", values.paymentTerms],
      ["Чем платит", values.paymentMethod],
      ["Как нашли", values.source],
      ["Менеджер", managerName],
    ];
    if (values.retail) {
      // Для нашего магазина «условия оплаты» и «чем платит» смысла не имеют:
      // счёта нет. Показываем направление, оно здесь главное.
      rows.splice(2, 0, ["Направление", RETAIL_LABELS[values.retail] ?? values.retail]);
    }
    // Каспи-номера показываем только тем, кто действительно платит Каспи:
    // иначе это два прочерка, которые все обходят глазами.
    const kaspi: [string, string][] =
      values.paymentMethod === KASPI_METHOD
        ? [
            ["Каспи Pay №1", values.kaspiPay1],
            ["Каспи Pay №2", values.kaspiPay2],
          ]
        : [];
    return (
      <Section
        tone="client"
        icon="client"
        title="Анкета"
        className="!mb-0"
        aside={
          canEdit && (
            <button onClick={() => setEditing(true)} className="btn-secondary !py-1.5 !min-h-0 text-sm">
              Изменить
            </button>
          )
        }
      >
      <div className="space-y-3">
        <dl className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="label">{label}</dt>
              <dd>
                {value || <span className="text-ink-muted">—</span>}
              </dd>
            </div>
          ))}
        </dl>
        {kaspi.length > 0 && (
          <div className="border-t border-line-hairline pt-3">
            <div className="text-sm font-medium mb-2">Kaspi Pay клиента</div>
            <dl className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
              {kaspi.map(([label, value]) => (
                <div key={label}>
                  <dt className="label">{label}</dt>
                  <dd>{value || <span className="text-ink-muted">—</span>}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {values.note && (
          <div className="border-t border-line-hairline pt-3 text-sm">
            <div className="label">Заметка</div>
            <div className="text-ink-secondary">{values.note}</div>
          </div>
        )}
      </div>
      </Section>
    );
  }

  const field = (label: string, key: keyof ClientCardValues, placeholder = "") => (
    <label className="text-sm block">
      <span className="label">{label}</span>
      <input
        className="input"
        placeholder={placeholder}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </label>
  );
  const select = (label: string, key: keyof ClientCardValues, options: readonly string[]) => (
    <label className="text-sm block">
      <span className="label">{label}</span>
      <select
        className="input"
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      >
        <option value="">Не указано</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Section tone="client" icon="client" title="Анкета · правка" className="!mb-0">
    <div className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-3">
        {field("Название клиента", "name")}
        {field("Город", "city")}
        {field("Магазин / точка", "shopName")}
        {select("Тип точки", "clientType", CLIENT_TYPES)}
        {field("Контактное лицо", "contactPerson")}
        <label className="text-sm block">
          <span className="label">Телефон</span>
          <PhoneInput value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} />
        </label>
        {field("WhatsApp / Instagram", "messenger")}
        {field("Адрес доставки", "address")}
        {select("Условия оплаты", "paymentTerms", PAYMENT_TERMS)}
        {select("Чем платит", "paymentMethod", PAYMENT_METHODS)}
        {select("Как нашли", "source", CLIENT_SOURCES)}
        {canSetRetail && (
          <label className="text-sm block">
            <span className="label">Наш магазин</span>
            <select
              className="input"
              value={form.retail}
              onChange={(e) => setForm((f) => ({ ...f, retail: e.target.value }))}
            >
              <option value="">Нет, это клиент</option>
              {RETAIL_ORDER.map((t) => (
                <option key={t} value={t}>
                  {RETAIL_LABELS[t] ?? t}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {form.paymentMethod === KASPI_METHOD && (
        <KaspiFields
          pay1={form.kaspiPay1}
          pay2={form.kaspiPay2}
          onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
        />
      )}
      <label className="text-sm block">
        <span className="label">Заметка</span>
        <textarea
          className="input"
          rows={2}
          placeholder="Что берёт, когда звонить, о чём договорились"
          value={form.note}
          onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
        />
      </label>
      {error && (
        <div role="alert" className="text-sm text-status-critical bg-status-critical/10 rounded-lg px-3 py-2">
          {error}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={save} disabled={pending} className="btn-primary disabled:opacity-50">
          {pending ? "Сохраняю…" : "Сохранить"}
        </button>
        <button
          onClick={() => {
            setForm(values);
            setEditing(false);
          }}
          className="btn-secondary"
        >
          Отмена
        </button>
      </div>
    </div>
    </Section>
  );
}
