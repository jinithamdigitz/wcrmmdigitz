'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ClipboardList, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface TaskStatus {
  id: string;
  status_name: string;
  description: string | null;
  color: string | null;
}
const blank = { status_name: '', description: '', color: '#64748b' };
async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  return typeof body?.error === 'string' ? body.error : 'Request failed';
}

export default function TaskStatusPage() {
  const [statuses, setStatuses] = useState<TaskStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TaskStatus | null>(null);
  const [form, setForm] = useState(blank);
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/task-status', {
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json();
      setStatuses(Array.isArray(body.statuses) ? body.statuses : []);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not load task statuses.'
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  function create() {
    setEditing(null);
    setForm(blank);
    setOpen(true);
  }
  function edit(item: TaskStatus) {
    setEditing(item);
    setForm({
      status_name: item.status_name,
      description: item.description ?? '',
      color: item.color ?? '#64748b',
    });
    setOpen(true);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch(
        editing ? `/api/task-status/${editing.id}` : '/api/task-status',
        {
          method: editing ? 'PATCH' : 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status_name: form.status_name.trim(),
            description: form.description.trim() || null,
            color: form.color || null,
          }),
        }
      );
      if (!response.ok) throw new Error(await responseError(response));
      toast.success(editing ? 'Task status updated.' : 'Task status created.');
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not save task status.'
      );
    } finally {
      setSaving(false);
    }
  }
  async function remove(item: TaskStatus) {
    if (!window.confirm(`Delete “${item.status_name}”? This cannot be undone.`))
      return;
    try {
      const response = await fetch(`/api/task-status/${item.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(await responseError(response));
      setStatuses((current) =>
        current.filter((status) => status.id !== item.id)
      );
      toast.success('Task status deleted.');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not delete task status.'
      );
    }
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="text-primary h-6 w-6" />
            <h1 className="text-2xl font-semibold tracking-tight">
              Task Status
            </h1>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Manage the statuses available for tasks.
          </p>
        </div>
        <Button className="w-full sm:w-auto" onClick={create}>
          <Plus className="mr-2 h-4 w-4" />
          Add Task Status
        </Button>
      </div>
      <section className="border-border bg-card overflow-hidden rounded-xl border">
        <div className="border-border border-b px-4 py-3">
          <h2 className="font-medium">Task Status List</h2>
          <p className="text-muted-foreground text-xs">
            {statuses.length} statuses
          </p>
        </div>
        {loading ? (
          <p className="text-muted-foreground px-4 py-12 text-center text-sm">
            Loading task statuses…
          </p>
        ) : statuses.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <ClipboardList className="text-muted-foreground mb-3 h-8 w-8" />
            <h3 className="font-medium">No task statuses yet</h3>
            <p className="text-muted-foreground mt-1 text-sm">
              Add a status to get started.
            </p>
          </div>
        ) : (
          <ul className="divide-border divide-y">
            {statuses.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className="mt-1.5 size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color || '#64748b' }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">
                      {item.status_name}
                    </p>
                    {item.description && (
                      <p className="text-muted-foreground mt-1 text-sm break-words whitespace-pre-wrap">
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => edit(item)}
                  >
                    <Pencil className="mr-2 h-4 w-4" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${item.status_name}`}
                    onClick={() => void remove(item)}
                  >
                    <Trash2 className="text-muted-foreground h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <form onSubmit={save} className="space-y-4">
            <DialogHeader>
              <DialogTitle>
                {editing ? 'Edit Task Status' : 'Add Task Status'}
              </DialogTitle>
              <DialogDescription>
                Set a name, description, and color for this task status.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="status-name">Status Name</Label>
              <Input
                id="status-name"
                maxLength={100}
                required
                value={form.status_name}
                onChange={(event) =>
                  setForm({ ...form, status_name: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="status-description">Description</Label>
              <Textarea
                id="status-description"
                rows={3}
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="status-color">Color</Label>
              <Input
                id="status-color"
                type="color"
                className="h-10 w-16 p-1"
                value={form.color}
                onChange={(event) =>
                  setForm({ ...form, color: event.target.value })
                }
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? 'Saving…'
                  : editing
                    ? 'Save Changes'
                    : 'Create Status'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
