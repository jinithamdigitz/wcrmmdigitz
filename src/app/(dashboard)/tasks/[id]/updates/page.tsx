
"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Clock,
  Edit,
  Loader2,
  MessageSquare,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

type Task = {
  id: number;
  title: string;
};

type TaskUpdate = {
  id: number;
  task_id: number;
  description: string;
  created_at: string;
};

export default function TaskUpdatesPage() {
  const params = useParams();
  const router = useRouter();
  const taskId = String(params.id);

  const [task, setTask] = useState<Task | null>(null);
  const [updates, setUpdates] = useState<TaskUpdate[]>([]);
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingDescription, setEditingDescription] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);

      const [taskResponse, updatesResponse] = await Promise.all([
        fetch(`/api/tasks/${taskId}`),
        fetch(`/api/task-updates?task_id=${taskId}`),
      ]);

      if (!taskResponse.ok) {
        throw new Error("Unable to load task details");
      }

      if (!updatesResponse.ok) {
        throw new Error("Unable to load task updates");
      }

      const taskData = await taskResponse.json();
      const updatesData = await updatesResponse.json();

      setTask(taskData.task ?? taskData);
      setUpdates(updatesData.updates ?? []);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Something went wrong"
      );
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function addUpdate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!description.trim()) {
      toast.error("Please enter an update");
      return;
    }

    try {
      setSubmitting(true);

      const response = await fetch("/api/task-updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task_id: Number(taskId),
          description: description.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to add update");
      }

      setDescription("");
      toast.success("Update added successfully");
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to add update"
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function saveEdit(updateId: number) {
    if (!editingDescription.trim()) {
      toast.error("Update description cannot be empty");
      return;
    }

    try {
      setSavingEdit(true);

      const response = await fetch(`/api/task-updates/${updateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: editingDescription.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to save update");
      }

      setEditingId(null);
      setEditingDescription("");
      toast.success("Update saved successfully");
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to save update"
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteUpdate(updateId: number) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this update?"
    );

    if (!confirmed) return;

    try {
      const response = await fetch(`/api/task-updates/${updateId}`, {
        method: "DELETE",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to delete update");
      }

      toast.success("Update deleted successfully");
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to delete update"
      );
    }
  }

  function formatDate(date: string) {
    return new Date(date).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!task) {
    return (
      <div className="p-6">
        <p className="text-muted-foreground">Task not found.</p>
        <button
          onClick={() => router.push("/tasks")}
          className="mt-4 text-sm text-primary hover:underline"
        >
          Back to Tasks
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Link
            href={`/tasks/${taskId}`}
            className="mt-1 rounded-md border p-2 hover:bg-muted"
            title="Back to Task Details"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>

          <div>
            <h1 className="text-2xl font-semibold">Task Updates</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {task.title}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <MessageSquare className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{updates.length}</span>
          <span className="text-muted-foreground">
            {updates.length === 1 ? "Update" : "Updates"}
          </span>
        </div>
      </div>

      {/* Add Update */}
      <div className="rounded-lg border bg-card p-5">
        <h2 className="mb-4 font-semibold">Add New Update</h2>

        <form onSubmit={addUpdate} className="space-y-4">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Write your task update here..."
            rows={4}
            className="w-full rounded-md border bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !description.trim()}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Add Update
            </button>
          </div>
        </form>
      </div>

      {/* Update History */}
      <div className="rounded-lg border bg-card p-5">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="font-semibold">Update History ({updates.length})</h2>
        </div>

        {updates.length === 0 ? (
          <div className="py-12 text-center">
            <MessageSquare className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
            <p className="font-medium">No updates yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add the first update for this task above.
            </p>
          </div>
        ) : (
          <div className="relative space-y-6">
            {updates.map((update, index) => (
              <div key={update.id} className="relative flex gap-4">
                {/* Timeline */}
                <div className="relative flex flex-col items-center">
                  <div className="z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-background">
                    <MessageSquare className="h-4 w-4 text-primary" />
                  </div>

                  {index !== updates.length - 1 && (
                    <div className="absolute top-9 h-[calc(100%+24px)] w-px bg-border" />
                  )}
                </div>

                {/* Update Content */}
                <div className="mb-2 min-w-0 flex-1 rounded-lg border p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      {formatDate(update.created_at)}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(update.id);
                          setEditingDescription(update.description);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"
                      >
                        <Edit className="h-3.5 w-3.5" />
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => deleteUpdate(update.id)}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>

                  {editingId === update.id ? (
                    <div className="space-y-3">
                      <textarea
                        value={editingDescription}
                        onChange={(e) =>
                          setEditingDescription(e.target.value)
                        }
                        rows={3}
                        className="w-full rounded-md border bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-primary"
                      />

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditingDescription("");
                          }}
                          className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs hover:bg-muted"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>

                        <button
                          type="button"
                          onClick={() => saveEdit(update.id)}
                          disabled={savingEdit}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-50"
                        >
                          {savingEdit ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save className="h-3.5 w-3.5" />
                          )}
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap text-sm leading-6">
                      {update.description}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
