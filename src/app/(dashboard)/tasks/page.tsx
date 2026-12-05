'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  CalendarDays,
  Eye,
  ListTodo,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Filter,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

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
  priority: 'low' | 'medium' | 'high' | 'urgent' | null;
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
  color: string | null;
}

const priorities = ['low', 'medium', 'high', 'urgent'] as const;

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  return typeof body?.error === 'string' ? body.error : 'Request failed';
}

function formatDate(value: string | null) {
  if (!value) return '—';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function priorityClass(priority: string | null) {
  switch (priority) {
    case 'urgent':
      return 'border-red-500/30 bg-red-500/10 text-red-600';
    case 'high':
      return 'border-orange-500/30 bg-orange-500/10 text-orange-600';
    case 'medium':
      return 'border-blue-500/30 bg-blue-500/10 text-blue-600';
    case 'low':
      return 'border-border bg-muted text-muted-foreground';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export default function TasksPage() {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [statuses, setStatuses] = useState<TaskStatus[]>([]);

  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | number | null>(null);

  const loadTasks = useCallback(async () => {
    setLoading(true);

    try {
      const params = new URLSearchParams();

      if (search.trim()) params.set('search', search.trim());
      if (projectFilter) params.set('project_id', projectFilter);
      if (statusFilter) params.set('status_id', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);

      const response = await fetch(`/api/tasks?${params.toString()}`, {
        credentials: 'same-origin',
      });

      if (!response.ok) throw new Error(await responseError(response));

      const body = await response.json();
      setTasks(Array.isArray(body.tasks) ? body.tasks : []);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not load tasks.'
      );
    } finally {
      setLoading(false);
    }
  }, [search, projectFilter, statusFilter, priorityFilter]);

  const loadDropdownData = useCallback(async () => {
    try {
      const [projectResponse, statusResponse] = await Promise.all([
        fetch('/api/projects', { credentials: 'same-origin' }),
        fetch('/api/task-status', { credentials: 'same-origin' }),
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
          : 'Could not load project and status filters.'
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

  async function removeTask(task: Task) {
    if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) {
      return;
    }

    setDeletingId(task.id);

    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });

      if (!response.ok) throw new Error(await responseError(response));

      setTasks((current) => current.filter((item) => item.id !== task.id));

      toast.success('Task deleted successfully.');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not delete task.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  function clearFilters() {
    setSearch('');
    setProjectFilter('');
    setStatusFilter('');
    setPriorityFilter('');
  }

  const hasFilters =
    search.trim() || projectFilter || statusFilter || priorityFilter;

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <ListTodo className="text-primary h-6 w-6" />
            <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Manage, organize and track your tasks.
          </p>
        </div>

        <Button
          className="w-full sm:mt-0 sm:w-auto"
          onClick={() => router.push('/tasks/create')}
        >
          <Plus className="mr-2 h-4 w-4" />
          Create Task
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="border-border bg-card rounded-xl border p-5">
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 text-primary rounded-lg p-3">
              <ListTodo className="h-5 w-5" />
            </div>
            <div>
              <p className="text-muted-foreground text-sm">Tasks displayed</p>
              <p className="text-2xl font-semibold">{tasks.length}</p>
            </div>
          </div>
        </section>

        <section className="border-border bg-card rounded-xl border p-5">
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 text-primary rounded-lg p-3">
              <Filter className="h-5 w-5" />
            </div>
            <div>
              <p className="text-muted-foreground text-sm">
                Available statuses
              </p>
              <p className="text-2xl font-semibold">{statuses.length}</p>
            </div>
          </div>
        </section>
      </div>

      {/* Filters */}
      <section className="border-border bg-card rounded-xl border p-4">
        <div className="mb-4 flex items-center gap-2">
          <Filter className="text-muted-foreground h-4 w-4" />
          <h2 className="font-medium">Search and Filters</h2>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="relative">
            <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tasks..."
              className="pl-9"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(event) => setProjectFilter(event.target.value)}
            className="border-input bg-background focus:ring-ring h-11 w-full max-w-full min-w-0 appearance-none truncate rounded-md border px-3 text-sm outline-none focus:ring-2"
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
            className="border-input bg-background focus:ring-ring h-11 w-full max-w-full min-w-0 appearance-none truncate rounded-md border px-3 text-sm outline-none focus:ring-2"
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
            className="border-input bg-background focus:ring-ring h-11 w-full max-w-full min-w-0 appearance-none truncate rounded-md border px-3 text-sm outline-none focus:ring-2"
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

      {/* Task list */}
      <section className="border-border bg-card overflow-hidden rounded-xl border">
        <div className="border-border flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="font-medium">Task List</h2>
            <p className="text-muted-foreground text-xs">
              {tasks.length} tasks
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void loadTasks()}
            disabled={loading}
            aria-label="Refresh tasks"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        {loading ? (
          <p className="text-muted-foreground px-4 py-12 text-center text-sm">
            Loading tasks…
          </p>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <ListTodo className="text-muted-foreground mb-3 h-8 w-8" />
            <h3 className="font-medium">No tasks yet</h3>
            <p className="text-muted-foreground mt-1 text-sm">
              Create a task or change your filters.
            </p>
            <Button
              className="mt-4"
              nativeButton={false}
              render={<Link href="/tasks/create" />}
            >
              <Plus className="mr-2 h-4 w-4" />
              Create Task
            </Button>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="border-border bg-muted/50 text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-4 py-3 font-medium">Task</th>
                    <th className="px-4 py-3 font-medium">Project</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                    <th className="px-4 py-3 font-medium">Due Date</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-border divide-y">
                  {tasks.map((task) => (
                    <tr
                      key={task.id}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          {task.image ? (
                            <img
                              src={task.image}
                              alt=""
                              className="border-border h-10 w-10 shrink-0 rounded-lg border object-cover"
                            />
                          ) : (
                            <div className="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                              <ListTodo className="h-5 w-5" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <Link
                              href={`/tasks/${task.id}`}
                              className="text-foreground hover:text-primary font-medium"
                            >
                              {task.title}
                            </Link>
                            {task.description && (
                              <p className="text-muted-foreground mt-1 max-w-xs truncate text-xs">
                                {task.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="text-muted-foreground px-4 py-4">
                        {task.project_title || '—'}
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
                                backgroundColor: task.status_color || '#64748b',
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
                          {task.priority || 'medium'}
                        </span>
                      </td>

                      <td className="text-muted-foreground px-4 py-4">
                        <span className="inline-flex items-center gap-2">
                          <CalendarDays className="h-4 w-4" />
                          {formatDate(task.due_date)}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => router.push(`/tasks/${task.id}`)}
                            title="View task"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() =>
                              router.push(`/tasks/${task.id}/edit`)
                            }
                            title="Edit task"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete task"
                            disabled={deletingId === task.id}
                            onClick={() => void removeTask(task)}
                          >
                            <Trash2 className="text-muted-foreground h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-border divide-y xl:hidden">
              {tasks.map((task) => (
                <article key={task.id} className="space-y-3 p-4">
                  <div className="flex min-w-0 items-start gap-3">
                    {task.image ? (
                      <img
                        src={task.image}
                        alt=""
                        className="border-border h-10 w-10 shrink-0 rounded-lg border object-cover"
                      />
                    ) : (
                      <div className="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                        <ListTodo className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/tasks/${task.id}`}
                        className="text-foreground hover:text-primary font-medium break-words"
                      >
                        {task.title}
                      </Link>
                      {task.description && (
                        <p className="text-muted-foreground mt-1 text-xs break-words">
                          {task.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-4">
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Project</p>
                      <p className="break-words">{task.project_title || '—'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Status</p>
                      {task.status_name ? (
                        <span
                          className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-1 font-medium"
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
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: task.status_color || '#64748b',
                            }}
                          />
                          <span className="truncate">{task.status_name}</span>
                        </span>
                      ) : (
                        <p>—</p>
                      )}
                    </div>
                    <div>
                      <p className="text-muted-foreground">Priority</p>
                      <span
                        className={`mt-1 inline-flex rounded-full border px-2 py-1 font-medium capitalize ${priorityClass(task.priority)}`}
                      >
                        {task.priority || 'medium'}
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
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => router.push(`/tasks/${task.id}`)}
                      title="View task"
                      aria-label={`View ${task.title}`}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => router.push(`/tasks/${task.id}/edit`)}
                      title="Edit task"
                      aria-label={`Edit ${task.title}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Delete task"
                      disabled={deletingId === task.id}
                      onClick={() => void removeTask(task)}
                      aria-label={`Delete ${task.title}`}
                    >
                      <Trash2 className="text-muted-foreground h-4 w-4" />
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
