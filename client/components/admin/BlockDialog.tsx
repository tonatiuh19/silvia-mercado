import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Repeat, Trash2 } from "lucide-react";
import { BLOCK_KINDS, type BlockInput, type BlockKind, type BlockPreview } from "@shared/api";
import { Modal } from "@/components/ui/Modal";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { api, formatAxiosError } from "@/lib/api";
import { BLOCK_STYLE, weekdayOfDate } from "@/lib/calendar";
import { addDays, formatWhen, todayLocal } from "@/lib/format";
import { useList } from "@/hooks/useList";
import { cn } from "@/lib/cn";
import { useAppDispatch } from "@/store/hooks";
import { deleteBlock, saveBlock } from "@/store/slices/adminSlice";

export type BlockDraft = {
  id?: number;
  series_id?: string | null;
  kind: BlockKind;
  all_day: boolean;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  reason: string;
};

export const emptyBlock = (date = todayLocal()): BlockDraft => ({ kind: "vacation", all_day: true, start_date: date, end_date: date, start_time: "10:00", end_time: "12:00", reason: "" });

/** Mon-first weekday order for the repeat chips. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/**
 * Create / edit a block. Before saving it asks the API which confirmed sessions fall inside; if any,
 * Silvia chooses to keep them (the block only stops new bookings) or cancel them and email each customer.
 */
export function BlockDialog({ open, initial, onClose, onSaved }: { open: boolean; initial: BlockDraft | null; onClose: () => void; onSaved?: (r: { cancelled: number; deleted?: number }) => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const weekdays = useList("admin.weekdays");
  const [d, setD] = useState<BlockDraft>(initial ?? emptyBlock());
  const [repeat, setRepeat] = useState(false);
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BlockPreview | null>(null);
  const [decision, setDecision] = useState<"keep" | "cancel">("keep");
  const editing = Boolean(initial?.id);

  useEffect(() => {
    if (!open) return;
    const base = initial ?? emptyBlock();
    setD(base);
    setRepeat(false);
    setRepeatDays([weekdayOfDate(base.start_date)]);
    setUntil(addDays(base.start_date, 28));
    setPreview(null);
    setDecision("keep");
    setError(null);
  }, [open, initial]);

  const set = (patch: Partial<BlockDraft>) => {
    setPreview(null);
    setError(null);
    setD((cur) => {
      const next = { ...cur, ...patch };
      if (patch.start_date && next.end_date < patch.start_date) next.end_date = patch.start_date;
      return next;
    });
  };

  const input = useMemo((): BlockInput => {
    const base: BlockInput = { kind: d.kind, all_day: d.all_day, start_date: d.start_date, end_date: d.end_date, reason: d.reason.trim() || undefined };
    if (!d.all_day) Object.assign(base, { start_time: d.start_time, end_time: d.end_time });
    if (repeat && !editing) base.repeat = { weekdays: repeatDays, until };
    return base;
  }, [d, repeat, repeatDays, until, editing]);

  const invalid = !d.start_date || !d.end_date || (!d.all_day && d.start_date === d.end_date && d.end_time <= d.start_time) || (repeat && (!repeatDays.length || !until));

  async function commit(conflicts?: "keep" | "cancel") {
    setBusy(true);
    const r = await dispatch(saveBlock({ id: initial?.id, input: { ...input, ...(conflicts ? { conflicts } : {}) } }));
    setBusy(false);
    if (saveBlock.fulfilled.match(r)) {
      onSaved?.({ cancelled: r.payload.cancelled });
      onClose();
    } else setError(r.payload ?? "errors.submitFailed");
  }

  async function submit() {
    if (preview?.conflicts.length) return commit(decision);
    setBusy(true);
    setError(null);
    try {
      const p = (await api.post<BlockPreview>("/admin/availability/blocks/preview", { ...input, ...(editing ? { id: initial!.id } : {}) })).data;
      // Editing a block onto the same sessions it already covered still asks: cancelling is explicit.
      if (p.conflicts.length) {
        setPreview(p);
        setBusy(false);
        return;
      }
      setBusy(false);
      await commit();
    } catch (e) {
      setBusy(false);
      setError(formatAxiosError(e));
    }
  }

  async function remove(scope: "one" | "series") {
    if (!initial?.id) return;
    setBusy(true);
    const r = await dispatch(deleteBlock({ id: initial.id, scope }));
    setBusy(false);
    if (deleteBlock.fulfilled.match(r)) {
      onSaved?.({ cancelled: 0, deleted: 1 });
      onClose();
    } else setError(r.payload ?? "errors.submitFailed");
  }

  const conflicts = preview?.conflicts ?? [];
  const label = conflicts.length ? (decision === "cancel" ? t("admin.blocks.saveAndCancel", { count: conflicts.length }) : t("admin.blocks.saveKeep")) : editing ? t("admin.blocks.update") : t("admin.blocks.save");

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={editing ? t("admin.blocks.editTitle") : t("admin.blocks.newTitle")}
      footer={
        <>
          {editing ? (
            <div className="mr-auto flex flex-wrap gap-2">
              <button type="button" className={cn(btnSmall, "text-destructive")} disabled={busy} onClick={() => remove("one")}>
                <Trash2 className="h-4 w-4" /> {t("admin.blocks.delete")}
              </button>
              {initial?.series_id ? (
                <button type="button" className={cn(btnSmall, "text-destructive")} disabled={busy} onClick={() => remove("series")}>
                  {t("admin.blocks.deleteSeries")}
                </button>
              ) : null}
            </div>
          ) : null}
          <button type="button" className={btnSmall} onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="button" className={cn(btnPrimary, "min-h-10 px-5 py-2 text-sm")} disabled={busy || Boolean(invalid)} onClick={submit}>
            {busy ? <Spinner /> : null} {label}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <fieldset>
          <legend className="text-sm font-medium text-navy-950">{t("admin.blocks.kind")}</legend>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={t("admin.blocks.kind")}>
            {BLOCK_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={d.kind === k}
                onClick={() => set({ kind: k })}
                className={cn("inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1 transition", d.kind === k ? BLOCK_STYLE[k].chip + " ring-2" : "bg-white text-slate-600 ring-border hover:ring-pink")}
              >
                <span className={cn("h-2.5 w-2.5 rounded-full", BLOCK_STYLE[k].dot)} aria-hidden />
                {t(`admin.blocks.kinds.${k}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-navy-950">
          <input type="checkbox" className="h-5 w-5 accent-pink" checked={d.all_day} onChange={(e) => set({ all_day: e.target.checked })} />
          {t("admin.blocks.allDay")}
        </label>

        <div className="grid gap-3 @container sm:grid-cols-2">
          <Field label={t("admin.blocks.startDate")}>
            <input type="date" value={d.start_date} min={editing ? undefined : todayLocal()} onChange={(e) => set({ start_date: e.target.value })} className={inputClass} />
          </Field>
          <Field label={d.all_day ? t("admin.blocks.endDateInclusive") : t("admin.blocks.endDate")}>
            <input type="date" value={d.end_date} min={d.start_date} onChange={(e) => set({ end_date: e.target.value })} className={inputClass} />
          </Field>
          {!d.all_day ? (
            <>
              <Field label={t("admin.blocks.startTime")}>
                <input type="time" step={900} value={d.start_time} onChange={(e) => set({ start_time: e.target.value })} className={inputClass} />
              </Field>
              <Field label={t("admin.blocks.endTime")}>
                <input type="time" step={900} value={d.end_time} onChange={(e) => set({ end_time: e.target.value })} className={inputClass} />
              </Field>
            </>
          ) : null}
        </div>

        {!editing ? (
          <div className="rounded-2xl bg-secondary/60 p-4">
            <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm font-medium text-navy-950">
              <input type="checkbox" className="h-5 w-5 accent-pink" checked={repeat} onChange={(e) => {
                  setPreview(null);
                  setRepeat(e.target.checked);
                  // Start from the chosen date's weekday and a month of repeats.
                  if (e.target.checked) {
                    setRepeatDays([weekdayOfDate(d.start_date)]);
                    setUntil(addDays(d.start_date, 28));
                  }
                }} />
              <Repeat className="h-4 w-4 text-slate-500" aria-hidden /> {t("admin.blocks.repeat")}
            </label>
            {repeat ? (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("admin.blocks.repeatDays")}>
                  {WEEK.map((wd) => {
                    const on = repeatDays.includes(wd);
                    return (
                      <button
                        key={wd}
                        type="button"
                        aria-pressed={on}
                        aria-label={weekdays[wd]}
                        onClick={() => (setPreview(null), setRepeatDays((cur) => (on ? cur.filter((x) => x !== wd) : [...cur, wd])))}
                        className={cn("grid h-10 w-10 place-items-center rounded-full text-sm font-semibold ring-1 transition", on ? "bg-navy text-white ring-navy" : "bg-white text-slate-600 ring-border hover:ring-pink")}
                      >
                        {weekdays[wd]?.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
                <Field label={t("admin.blocks.repeatUntil")} className="max-w-xs">
                  <input type="date" value={until} min={d.start_date} max={addDays(d.start_date, 366)} onChange={(e) => (setPreview(null), setUntil(e.target.value))} className={inputClass} />
                </Field>
              </div>
            ) : null}
          </div>
        ) : initial?.series_id ? (
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <Repeat className="h-4 w-4" aria-hidden /> {t("admin.blocks.editOneOfSeries")}
          </p>
        ) : null}

        <Field label={t("admin.blocks.note")} hint={t("admin.blocks.noteHint")} optional>
          <input value={d.reason} maxLength={160} onChange={(e) => set({ reason: e.target.value })} className={inputClass} placeholder={t("admin.blocks.notePlaceholder")} />
        </Field>

        {conflicts.length ? (
          <div className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200" role="alert">
            <p className="flex items-center gap-2 font-semibold text-amber-900">
              <AlertTriangle className="h-5 w-5" aria-hidden /> {t("admin.blocks.conflictsTitle", { count: conflicts.length })}
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-amber-900">
              {conflicts.map((b) => (
                <li key={b.id} className="rounded-xl bg-white/70 px-3 py-2">
                  <span className="font-semibold">{b.customer_name}</span> · {b.product_name}
                  <span className="block text-xs text-amber-800">{formatWhen(b.starts_at)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 space-y-2" role="radiogroup" aria-label={t("admin.blocks.conflictsQuestion")}>
              {(["keep", "cancel"] as const).map((v) => (
                <label key={v} className={cn("flex cursor-pointer gap-3 rounded-xl bg-white p-3 text-sm ring-1", decision === v ? "ring-2 ring-navy" : "ring-amber-200")}>
                  <input type="radio" name="block-conflicts" className="mt-0.5 h-4 w-4 accent-navy" checked={decision === v} onChange={() => setDecision(v)} />
                  <span>
                    <span className="block font-semibold text-navy-950">{t(`admin.blocks.conflicts.${v}`)}</span>
                    <span className="block text-slate-600">{t(`admin.blocks.conflicts.${v}Hint`)}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ) : null}
        <FormError error={error} />
      </div>
    </Modal>
  );
}
