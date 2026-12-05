'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowLeft,
  CalendarDays,
  FolderKanban,
  Loader2,
  Pencil,
  Trash2,
  MessageSquare,
  Send,
  X,
  Clock,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

type Task = {
  id: number;
  title: string;
  description?: string | null;
  image?: string | null;
  project_id?: number | null;
  project_title?: string | null;
  status_id?: number | null;
  status_name?: string | null;
  status_color?: string | null;
  priority?: string | null;
  start_date?: string | null;
  due_date?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type TaskUpdate = {
  id: number;
  task_id: number;
  description: string;
  created_at: string;
};

export default function TaskDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const taskId = String(params.id);

  const [task, setTask] = useState<Task | null>(null);
  const [updates, setUpdates] = useState<TaskUpdate[]>([]);

  const [loading, setLoading] = useState(true);
  const [updatesLoading, setUpdatesLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [newDescription, setNewDescription] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingDescription, setEditingDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    async function loadTask() {
      try {
        const response = await fetch(`/api/tasks/${taskId}`);
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load task');
        }

        setTask(result.task ?? result);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Unable to load task'
        );
      } finally {
        setLoading(false);
      }
    }

    loadTask();
  }, [taskId]);

  async function loadUpdates() {
    setUpdatesLoading(true);

    try {
      const response = await fetch(`/api/task-updates?task_id=${taskId}`);

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load task updates');
      }

      setUpdates(Array.isArray(result.updates) ? result.updates : []);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to load task updates'
      );
    } finally {
      setUpdatesLoading(false);
    }
  }

  useEffect(() => {
    void loadUpdates();
  }, [taskId]);

  async function addUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const description = newDescription.trim();

    if (!description) {
      toast.error('Please enter an update');
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch('/api/task-updates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          task_id: Number(taskId),
          description,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Unable to add update');
      }

      setNewDescription('');
      toast.success('Task update added successfully');

      await loadUpdates();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to add update'
      );
    } finally {
      setSubmitting(false);
    }
  }

  function startEditing(update: TaskUpdate) {
    setEditingId(update.id);
    setEditingDescription(update.description);
  }

  async function saveUpdate(updateId: number) {
    const description = editingDescription.trim();

    if (!description) {
      toast.error('Update description is required');
      return;
    }

    setSavingEdit(true);

    try {
      const response = await fetch(`/api/task-updates/${updateId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ description }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Unable to update');
      }

      setEditingId(null);
      setEditingDescription('');

      toast.success('Update saved successfully');
      await loadUpdates();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update');
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteUpdate(updateId: number) {
    if (!window.confirm('Delete this task update?')) {
      return;
    }

    try {
      const response = await fetch(`/api/task-updates/${updateId}`, {
        method: 'DELETE',
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Unable to delete update');
      }

      setUpdates((current) =>
        current.filter((update) => update.id !== updateId)
      );

      toast.success('Task update deleted successfully');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to delete update'
      );
    }
  }

  async function deleteTask() {
    if (!window.confirm('Are you sure you want to delete this task?')) {
      return;
    }

    setDeleting(true);

    try {
      const response = await fetch(`/api/tasks/${taskId}`, {
        method: 'DELETE',
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Unable to delete task');
      }

      toast.success('Task deleted successfully');
      router.push('/tasks');
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to delete task'
      );
    } finally {
      setDeleting(false);
    }
  }

  function formatDate(value?: string | null) {
    if (!value) return '—';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function formatDateTime(value: string) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!task) {
    return (
      <div className="space-y-4">
        <Button variant="outline" onClick={() => router.push('/tasks')}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Tasks
        </Button>
        <p className="text-muted-foreground">Task not found.</p>
      </div>
    );
  }

  const imageUrl = task.image
    ? task.image.startsWith('/')
      ? task.image
      : `/api/storage/file?bucket=task-images&path=${encodeURIComponent(task.image)}`
    : '';

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/tasks"
            className="border-input hover:bg-accent inline-flex h-9 w-9 items-center justify-center rounded-md border"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Task Details
            </h1>
            <p className="text-muted-foreground text-sm">
              View task information and progress updates.
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => router.push(`/tasks/${taskId}/updates`)}
          >
            <MessageSquare className="mr-2 h-4 w-4" />
            View All Updates
          </Button>
          <Button
            variant="outline"
            onClick={() => router.push(`/tasks/${taskId}/edit`)}
          >
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </Button>

          <Button
            variant="destructive"
            onClick={deleteTask}
            disabled={deleting}
          >
            {deleting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Delete
          </Button>
        </div>
      </div>

      {/* Task Information */}
      <div className="border-border bg-card rounded-lg border p-6">
        <div className="space-y-6">
          <div>
            <p className="text-muted-foreground text-sm">Task Title</p>
            <h2 className="mt-1 text-xl font-semibold">{task.title}</h2>
          </div>

          {task.description && (
            <div>
              <p className="text-muted-foreground text-sm">Description</p>
              <p className="mt-2 text-sm whitespace-pre-wrap">
                {task.description}
              </p>
            </div>
          )}

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-muted-foreground mb-2 text-sm">Project</p>
              <div className="flex items-center gap-2 text-sm">
                <FolderKanban className="text-muted-foreground h-4 w-4" />
                {task.project_title || 'No project assigned'}
              </div>
            </div>

            <div>
              <p className="text-muted-foreground mb-2 text-sm">Task Status</p>
              <span
                className="inline-flex rounded-full px-3 py-1 text-sm"
                style={{
                  backgroundColor: task.status_color || '#64748b',
                  color: '#ffffff',
                }}
              >
                {task.status_name || 'No status'}
              </span>
            </div>

            <div>
              <p className="text-muted-foreground mb-2 text-sm">Priority</p>
              <span className="text-sm font-medium capitalize">
                {task.priority || 'Medium'}
              </span>
            </div>

            <div>
              <p className="text-muted-foreground mb-2 text-sm">Start Date</p>
              <div className="flex items-center gap-2 text-sm">
                <CalendarDays className="text-muted-foreground h-4 w-4" />
                {formatDate(task.start_date)}
              </div>
            </div>

            <div>
              <p className="text-muted-foreground mb-2 text-sm">Due Date</p>
              <div className="flex items-center gap-2 text-sm">
                <CalendarDays className="text-muted-foreground h-4 w-4" />
                {formatDate(task.due_date)}
              </div>
            </div>

            <div>
              <p className="text-muted-foreground mb-2 text-sm">Created</p>
              <p className="text-sm">{formatDate(task.created_at)}</p>
            </div>
          </div>

          {imageUrl && (
            <div>
              <p className="text-muted-foreground mb-2 text-sm">Task Image</p>
              <img
                src={imageUrl}
                alt={task.title}
                className="border-border max-h-80 rounded-lg border object-contain"
              />
            </div>
          )}
        </div>
      </div>

      {/* Task Updates */}
      <section className="border-border bg-card rounded-lg border">
        <div className="border-border flex items-center justify-between border-b px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 text-primary rounded-lg p-2">
              <MessageSquare className="h-5 w-5" />
            </div>

            <div>
              <h2 className="font-semibold">Task Updates</h2>
              <p className="text-muted-foreground text-xs">
                {updates.length} {updates.length === 1 ? 'update' : 'updates'}
              </p>
            </div>
          </div>
        </div>

        {/* Add Update Form */}
        <form
          onSubmit={addUpdate}
          className="border-border space-y-3 border-b p-6"
        >
          <label className="text-sm font-medium">Add a progress update</label>

          <Textarea
            value={newDescription}
            onChange={(event) => setNewDescription(event.target.value)}
            placeholder="What is the latest progress on this task?"
            rows={4}
            maxLength={5000}
          />

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={submitting || !newDescription.trim()}
            >
              {submitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              {submitting ? 'Submitting...' : 'Submit Update'}
            </Button>
          </div>
        </form>

        {/* Timeline */}
        <div className="p-6">
          <h3 className="mb-6 font-medium">Update History</h3>

          {updatesLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
            </div>
          ) : updates.length === 0 ? (
            <div className="py-10 text-center">
              <MessageSquare className="text-muted-foreground mx-auto mb-3 h-9 w-9" />
              <p className="font-medium">No updates yet</p>
              <p className="text-muted-foreground mt-1 text-sm">
                Add the first progress update for this task.
              </p>
            </div>
          ) : (
            <div className="relative space-y-6">
              {updates.map((update, index) => (
                <div key={update.id} className="relative flex gap-4">
                  {/* Timeline line and marker */}
                  <div className="relative flex w-6 shrink-0 justify-center">
                    {index !== updates.length - 1 && (
                      <div className="bg-border absolute top-6 bottom-[-28px] w-px" />
                    )}

                    <div className="border-primary bg-background relative z-10 mt-1 flex h-6 w-6 items-center justify-center rounded-full border-2">
                      <div className="bg-primary h-2 w-2 rounded-full" />
                    </div>
                  </div>

                  {/* Update card */}
                  <div className="border-border bg-background min-w-0 flex-1 rounded-lg border p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
                          <Clock className="h-3 w-3" />
                          {formatDateTime(update.created_at)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title="Edit update"
                          onClick={() => startEditing(update)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title="Delete update"
                          onClick={() => void deleteUpdate(update.id)}
                        >
                          <Trash2 className="text-destructive h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    {editingId === update.id ? (
                      <div className="space-y-3">
                        <Textarea
                          value={editingDescription}
                          onChange={(event) =>
                            setEditingDescription(event.target.value)
                          }
                          rows={3}
                          maxLength={5000}
                        />

                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingId(null);
                              setEditingDescription('');
                            }}
                          >
                            <X className="mr-1 h-4 w-4" />
                            Cancel
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            disabled={savingEdit}
                            onClick={() => void saveUpdate(update.id)}
                          >
                            {savingEdit && (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            )}
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-foreground text-sm leading-6 whitespace-pre-wrap">
                        {update.description}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
