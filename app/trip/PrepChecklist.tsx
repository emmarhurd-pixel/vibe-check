"use client";

import { useState, type FormEvent } from "react";
import { addDays, daysBetween, todayString, type PrepState, type PrepTask } from "../prep-list";
import { formatDate } from "../format";
import { shopLinks } from "../shop-links";

type Props = {
  tasks: PrepTask[];
  prep: PrepState;
  onChange: (next: PrepState) => void;
  start: string;
  end: string;
  accent: string;
  text: string;
  background: string;
};

function weekday(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });
}

function countdown(today: string, start: string, end: string): string {
  const until = daysBetween(today, start);
  if (until > 1) return `Leaving in ${until} days`;
  if (until === 1) return "Leaving tomorrow";
  if (until === 0) return "Leaving today";
  if (today <= end) return "You're on your trip!";
  return "This trip is over";
}

export default function PrepChecklist({ tasks, prep, onChange, start, end, accent, text, background }: Props) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");

  const today = todayString();
  const hairline = `color-mix(in srgb, ${text} 20%, transparent)`;
  const faintBorder = `color-mix(in srgb, ${text} 25%, transparent)`;

  const hidden = new Set(prep.hidden);
  const done = new Set(prep.done);
  const hiddenCount = tasks.filter((t) => hidden.has(t.id)).length;

  const visible = [...tasks.filter((t) => !hidden.has(t.id)), ...prep.custom]
    .map((task, i) => ({ task, i }))
    .sort((a, b) => a.task.due.localeCompare(b.task.due) || a.i - b.i)
    .map(({ task }) => task);

  const doneCount = visible.filter((t) => done.has(t.id)).length;
  const percent = visible.length > 0 ? Math.round((doneCount / visible.length) * 100) : 0;

  // Group the tasks by their due date
  const groups: { date: string; tasks: PrepTask[] }[] = [];
  for (const task of visible) {
    const last = groups[groups.length - 1];
    if (last && last.date === task.due) last.tasks.push(task);
    else groups.push({ date: task.due, tasks: [task] });
  }

  const dayBefore = addDays(start, -1);
  const defaultDue = dayBefore < today ? today : dayBefore;

  function toggle(id: string) {
    onChange({
      ...prep,
      done: done.has(id) ? prep.done.filter((d) => d !== id) : [...prep.done, id],
    });
  }

  function remove(task: PrepTask) {
    if (task.custom) {
      onChange({
        ...prep,
        custom: prep.custom.filter((t) => t.id !== task.id),
        done: prep.done.filter((d) => d !== task.id),
      });
    } else {
      onChange({ ...prep, hidden: [...prep.hidden, task.id] });
    }
  }

  function restore() {
    onChange({ ...prep, hidden: [] });
  }

  function addTask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = title.trim().slice(0, 100);
    if (!name) return;
    onChange({
      ...prep,
      custom: [
        ...prep.custom,
        { id: `mine-${Date.now()}`, title: name, detail: "", due: due || defaultDue, custom: true },
      ],
    });
    setTitle("");
    setDue("");
  }

  const inputClass = "rounded-lg border bg-transparent px-3 py-2 text-sm";

  return (
    <section className="rounded-xl p-4" style={{ border: `1px solid ${hairline}` }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold">Prep checklist</h2>
        <span className="text-sm font-medium" style={{ color: accent }}>
          {countdown(today, start, end)}
        </span>
      </div>

      {/* Progress */}
      <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ backgroundColor: faintBorder }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${percent}%`, backgroundColor: accent }} />
      </div>
      <p className="mt-1 text-xs opacity-70">
        {doneCount} of {visible.length} done
      </p>

      {/* Tasks by date */}
      {groups.map((group) => {
        const late = group.date < today;
        const label = group.date === today ? "Today" : `By ${weekday(group.date)} ${formatDate(group.date)}`;
        return (
          <div key={group.date} className="mt-5">
            <h3 className="text-[11px] uppercase tracking-[0.2em] opacity-70">{label}</h3>
            <ul className="mt-2 space-y-2">
              {group.tasks.map((task) => {
                const isDone = done.has(task.id);
                return (
                  <li key={task.id} className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={isDone}
                      onChange={() => toggle(task.id)}
                      aria-label={task.title}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer"
                      style={{ accentColor: accent }}
                    />
                    <div className={`flex-1 ${isDone ? "opacity-50" : ""}`}>
                      <p className={isDone ? "line-through" : ""}>
                        {task.title}
                        {late && !isDone && (
                          <span className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                            style={{ backgroundColor: accent, color: background }}>
                            Overdue
                          </span>
                        )}
                      </p>
                      {task.detail && <p className="mt-0.5 text-xs opacity-80">{task.detail}</p>}
                      {task.shop && !isDone && (
                        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                          {shopLinks(task.shop).map((link) => (
                            <a
                              key={link.label}
                              href={link.href}
                              target="_blank"
                              rel="noreferrer"
                              className="underline"
                              style={{ color: accent }}
                            >
                              {link.label} ↗
                            </a>
                          ))}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(task)}
                      aria-label={`Remove ${task.title}`}
                      className="shrink-0 text-xs underline opacity-60"
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}

      {/* Add your own */}
      <form onSubmit={addTask} className="mt-5 flex flex-wrap gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add your own, e.g. Pick up dry cleaning"
          maxLength={100}
          aria-label="Your own task"
          className={`${inputClass} min-w-0 flex-1`}
          style={{ borderColor: faintBorder }}
        />
        <input
          type="date"
          value={due || defaultDue}
          onChange={(e) => setDue(e.target.value)}
          aria-label="Due date"
          className={inputClass}
          style={{ borderColor: faintBorder }}
        />
        <button
          type="submit"
          disabled={!title.trim()}
          className="rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40"
          style={{ backgroundColor: accent, color: background }}
        >
          Add
        </button>
      </form>

      {hiddenCount > 0 && (
        <button type="button" onClick={restore} className="mt-3 text-xs underline opacity-70">
          Bring back {hiddenCount} removed task{hiddenCount === 1 ? "" : "s"}
        </button>
      )}
    </section>
  );
}