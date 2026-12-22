"use client";

import { Check, X } from "lucide-react";
import {
  SHIFT_COLOR_OPTIONS,
  SHIFT_TASK_LIMIT,
  commitShiftTaskDraft,
} from "@/lib/scheduling/employee-schedule";

export function ScheduleShiftChecklistFields({
  tasks,
  taskDraft,
  color,
  onTasksChange,
  onTaskDraftChange,
  onColorChange,
}: {
  tasks: string[];
  taskDraft: string;
  color: string;
  onTasksChange: (tasks: string[]) => void;
  onTaskDraftChange: (value: string) => void;
  onColorChange: (color: string) => void;
}) {
  const addTask = () => {
    const next = commitShiftTaskDraft(tasks, taskDraft);
    if (next === tasks) return;
    onTasksChange(next);
    onTaskDraftChange("");
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">
            Task checklist
          </span>
          <span className="text-[11px] font-medium text-[#94A3B8]">
            {tasks.length}/{SHIFT_TASK_LIMIT}
          </span>
        </div>
        {tasks.length > 0 ? (
          <ul className="mb-2 space-y-1.5">
            {tasks.map((task, index) => (
              <li
                key={`${task}-${index}`}
                className="flex min-h-10 items-center gap-2.5 rounded-[8px] border border-[#E2E8F0] bg-white px-3 py-2"
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ECFDF5] text-[#047857]">
                  <Check className="h-3 w-3" aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-sm leading-5 text-[#0F172A]">{task}</span>
                <button
                  type="button"
                  aria-label={`Remove task ${task}`}
                  onClick={() => onTasksChange(tasks.filter((_, itemIndex) => itemIndex !== index))}
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={taskDraft}
            maxLength={80}
            placeholder="Add a task and press Enter"
            aria-label="New shift task"
            onChange={(event) => onTaskDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addTask();
            }}
            className="h-10 min-w-0 flex-1 cursor-text rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none transition placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary,#012352)] focus:ring-1 focus:ring-[color:var(--brand-primary,#012352)]"
          />
          <button
            type="button"
            onClick={addTask}
            disabled={!taskDraft.trim() || tasks.length >= SHIFT_TASK_LIMIT}
            className="h-10 shrink-0 cursor-pointer rounded-[8px] border border-[#CBD5E1] bg-white px-3.5 text-sm font-semibold text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">
            Color
          </span>
          <span className="text-[11px] font-medium text-[#94A3B8]">Optional</span>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Shift color">
          <button
            type="button"
            role="radio"
            aria-checked={!color}
            aria-label="No shift color"
            onClick={() => onColorChange("")}
            className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border bg-white text-[#64748B] transition ${
              !color
                ? "border-[color:var(--brand-primary,#012352)] ring-2 ring-[color:var(--brand-primary,#012352)] ring-offset-2"
                : "border-[#CBD5E1] hover:border-[#94A3B8]"
            }`}
          >
            <span className="text-[11px] font-semibold leading-none">—</span>
          </button>
          {SHIFT_COLOR_OPTIONS.map((option) => {
            const selected = color === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${option.label} shift color`}
                title={option.label}
                onClick={() => onColorChange(option.value)}
                style={{ backgroundColor: option.value }}
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition ${
                  selected
                    ? "border-white ring-2 ring-[color:var(--brand-primary,#012352)] ring-offset-2"
                    : "border-transparent hover:scale-105"
                }`}
              >
                {selected ? <Check className="h-3.5 w-3.5 text-white" aria-hidden /> : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
