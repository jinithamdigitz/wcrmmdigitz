
"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CalendarDays,
  Eye,
  ListTodo,
  RefreshCw,
  Search,
  Filter,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Task {
  id: string | number;
  title: string;
  description: string | null;
  image: string | null;
  project_id: string | number | null;
  project_title: string | null;
  status_id: string | number | null;
  status_name: string | null;
  status_color: string | null;
  assigned_to: string | number | null;
  priority: "low" | "medium" | "high" | "urgent" | null;
  start_date: string | null;
  due_date: string | null;
  created_at: string;
}

interface Project {
  id: string | number;
  title: string;
}

interface TaskStatus {
  id: string | number;
  status_name: string;
}

const priorities = ["low", "medium", "high", "urgent"] as const;

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  return typeof body?.error === "string"
    ? body.error
    : "Request failed";
}

function formatDate(value: string | null) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function priorityClass(priority: string | null) {
  switch (priority) {
    case "urgent":
      return "border-red-500/30 bg-red-500/10 text-red-600";
    case "high":
      return "border-orange-500/30 bg-orange-500/10 text-orange-600";
    case "medium":
      return "border-blue-500/30 bg-blue-500/10 text-blue-600";
    case "low":
      return "border-border bg-muted text-muted-foreground";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

export default function AssignedTasksPage() {
  const router = useRouter();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [statuses, setStatuses] = useState<TaskStatus[]>([]);

  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const [loading, setLoading] = useState(true);

  const loadTasks = useCallback(async () => {
    setLoading(true);

    try {
      const params = new URLSearchParams();

      if (search.trim()) params.set("search", search.trim());
      if (projectFilter) params.set("project_id", projectFilter);
      if (statusFilter) params.set("status_id", statusFilter);
      if (priorityFilter) params.set("priority", priorityFilter);

      const response = await fetch(
        `/api/tasks/assigned?${params.toString()}`,
        {
          credentials: "same-origin",
          cache: "no-store",
        }
      );

      if (!response.ok) {
        throw new Error(await responseError(response));
      }

      const body = await response.json();
      setTasks(Array.isArray(body.tasks) ? body.tasks : []);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not load assigned tasks."
      );
    } finally {
      setLoading(false);
    }
  }, [search, projectFilter, statusFilter, priorityFilter]);

  const loadDropdownData = useCallback(async () => {
    try {
      const [projectResponse, statusResponse] = await Promise.all([
        fetch("/api/projects", { credentials: "same-origin" }),
        fetch("/api/task-status", { credentials: "same-origin" }),
      ]);

      if (!projectResponse.ok) {
        throw new Error(await responseError(projectResponse));
      }

      if (!statusResponse.ok) {
        throw new Error(await responseError(statusResponse));
      }

      const projectBody = await projectResponse.json();
      const statusBody = await statusResponse.json();

      setProjects(
        Array.isArray(projectBody.projects) ? projectBody.projects : []
      );

      setStatuses(
        Array.isArray(statusBody.statuses) ? statusBody.statuses : []
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not load filters."
      );
    }
  }, []);

  useEffect(() => {
    void loadDropdownData();
  }, [loadDropdownData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTasks();
    }, 300);

    return () => clearTimeout(timer);
  }, [loadTasks]);

  function clearFilters() {
    setSearch("");
    setProjectFilter("");
    setStatusFilter("");
    setPriorityFilter("");
  }

  const hasFilters =
    search.trim() || projectFilter || statusFilter || priorityFilter;

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <UserCheck className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight">
              Assigned Tasks
            </h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Tasks assigned to you by other users and team members.
          </p>
        </div>
      </div>

      {/* Summary */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-primary/10 p-3 text-primary">
            <ListTodo className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm text-muted-foreground">
              Assigned tasks displayed
            </p>
            <p className="text-2xl font-semibold">{tasks.length}</p>
          </div>
        </div>
      </section>

      {/* Filters */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-4 flex items-center gap-2">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-medium">Search and Filters</h2>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search assigned tasks..."
              className="pl-9"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(event) => setProjectFilter(event.target.value)}
            className="h-11 w-full min-w-0 max-w-full appearance-none truncate rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">All Projects</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-11 w-full min-w-0 max-w-full appearance-none truncate rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">All Statuses</option>
            {statuses.map((status) => (
              <option key={status.id} value={status.id}>
                {status.status_name}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(event) => setPriorityFilter(event.target.value)}
            className="h-11 w-full min-w-0 max-w-full appearance-none truncate rounded-md border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">All Priorities</option>
            {priorities.map((priority) => (
              <option key={priority} value={priority}>
                {priority.charAt(0).toUpperCase() + priority.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!hasFilters}
            onClick={clearFilters}
          >
            Clear filters
          </Button>
        </div>
      </section>

      {/* Task List */}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="font-medium">Assigned Task List</h2>
            <p className="text-xs text-muted-foreground">
              {tasks.length} tasks
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void loadTasks()}
            disabled={loading}
            aria-label="Refresh assigned tasks"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
          </Button>
        </div>

        {loading ? (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            Loading assigned tasks…
          </p>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <UserCheck className="mb-3 h-8 w-8 text-muted-foreground" />
            <h3 className="font-medium">No assigned tasks</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Tasks assigned to you will appear here.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[800px] text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Task</th>
                    <th className="px-4 py-3 font-medium">Project</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                    <th className="px-4 py-3 font-medium">Due Date</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-border">
                  {tasks.map((task) => (
                    <tr
                      key={task.id}
                      className="transition-colors hover:bg-muted/30"
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          {task.image ? (
                            <img
                              src={task.image}
                              alt=""
                              className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                              <ListTodo className="h-5 w-5" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <Link
                              href={`/tasks/${task.id}`}
                              className="font-medium text-foreground hover:text-primary"
                            >
                              {task.title}
                            </Link>
                            {task.description && (
                              <p className="mt-1 max-w-xs truncate text-xs text-muted-foreground">
                                {task.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 text-muted-foreground">
                        {task.project_title || "—"}
                      </td>

                      <td className="px-4 py-4">
                        {task.status_name ? (
                          <span
                            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium"
                            style={{
                              backgroundColor: task.status_color
                                ? `${task.status_color}20`
                                : undefined,
                              borderColor: task.status_color
                                ? `${task.status_color}50`
                                : undefined,
                              color: task.status_color || undefined,
                            }}
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{
                                backgroundColor: task.status_color || "#64748b",
                              }}
                            />
                            {task.status_name}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full border px-3 py-1 text-xs font-medium capitalize ${priorityClass(
                            task.priority
                          )}`}
                        >
                          {task.priority || "medium"}
                        </span>
                      </td>

                      <td className="px-4 py-4 text-muted-foreground">
                        <span className="inline-flex items-center gap-2">
                          <CalendarDays className="h-4 w-4" />
                          {formatDate(task.due_date)}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <div className="flex justify-end">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => router.push(`/tasks/${task.id}`)}
                            title="View task"
                            aria-label={`View ${task.title}`}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile list */}
            <div className="divide-y divide-border xl:hidden">
              {tasks.map((task) => (
                <article key={task.id} className="space-y-3 p-4">
                  <div className="flex min-w-0 items-start gap-3">
                    {task.image ? (
                      <img
                        src={task.image}
                        alt=""
                        className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <ListTodo className="h-5 w-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/tasks/${task.id}`}
                        className="break-words font-medium text-foreground hover:text-primary"
                      >
                        {task.title}
                      </Link>
                      {task.description && (
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          {task.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-4">
                    <div>
                      <p className="text-muted-foreground">Project</p>
                      <p>{task.project_title || "—"}</p>
                    </div>

                    <div>
                      <p className="text-muted-foreground">Status</p>
                      <p>{task.status_name || "—"}</p>
                    </div>

                    <div>
                      <p className="text-muted-foreground">Priority</p>
                      <span
                        className={`mt-1 inline-flex rounded-full border px-2 py-1 font-medium capitalize ${priorityClass(
                          task.priority
                        )}`}
                      >
                        {task.priority || "medium"}
                      </span>
                    </div>

                    <div>
                      <p className="text-muted-foreground">Due Date</p>
                      <p className="mt-1 inline-flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        {formatDate(task.due_date)}
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => router.push(`/tasks/${task.id}`)}
                      title="View task"
                      aria-label={`View ${task.title}`}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
