"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Option = {
  id: number;
  title?: string;
  status_name?: string;
};

type UserOption = {
  id: string;
  full_name: string | null;
  email: string;
};

type Task = {
  id: number;
  title: string;
  description?: string | null;
  image?: string | null;
  project_id?: number | null;
  status_id?: number | null;
  assigned_to?: string | null;
  priority?: string | null;
  start_date?: string | null;
  due_date?: string | null;
};

export default function EditTaskPage() {
  const router = useRouter();
  const params = useParams();
  const taskId = String(params.id);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [projects, setProjects] = useState<Option[]>([]);
  const [statuses, setStatuses] = useState<Option[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");

  const [form, setForm] = useState({
    title: "",
    description: "",
    project_id: "",
    status_id: "",
    assigned_to: "",
    priority: "medium",
    start_date: "",
    due_date: "",
    image: "",
  });

  useEffect(() => {
    async function loadData() {
      try {
        const [taskRes, projectsRes, statusesRes, usersRes] = await Promise.all([
          fetch(`/api/tasks/${taskId}`),
          fetch("/api/projects"),
          fetch("/api/task-status"),
          fetch("/api/tasks/assignees"),
        ]);

        const taskData = await taskRes.json();
        const projectsData = await projectsRes.json();
        const statusesData = await statusesRes.json();
        const usersData = await usersRes.json();

        if (!usersRes.ok) {
          throw new Error(usersData.error || "Unable to load assignees");
        }

        if (!taskRes.ok) {
          throw new Error(taskData.error || "Unable to load task");
        }

        const task: Task = taskData.task ?? taskData;

        setProjects(projectsData.projects || []);
        setStatuses(statusesData.statuses || []);
        setUsers(usersData.users || []);

        setForm({
          title: task.title || "",
          description: task.description || "",
          project_id: task.project_id ? String(task.project_id) : "",
          status_id: task.status_id ? String(task.status_id) : "",
          assigned_to: task.assigned_to ? String(task.assigned_to) : "",
          priority: task.priority || "medium",
          start_date: task.start_date
            ? String(task.start_date).slice(0, 10)
            : "",
          due_date: task.due_date
            ? String(task.due_date).slice(0, 10)
            : "",
          image: task.image || "",
        });

        if (task.image) {
          const imageUrl = task.image.startsWith("/")
            ? task.image
            : `/api/storage/file?bucket=task-images&path=${encodeURIComponent(task.image)}`;

          setImagePreview(imageUrl);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Unable to load task"
        );
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [taskId]);

  function updateField(name: string, value: string) {
    setForm((previous) => ({ ...previous, [name]: value }));
  }

  function handleImageChange(file?: File) {
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Please select a JPG, PNG or WEBP image");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be smaller than 5 MB");
      return;
    }

    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  async function uploadImage() {
    if (!imageFile) return form.image;

    const uploadData = new FormData();
    uploadData.append("file", imageFile);
    uploadData.append("bucket", "task-images");

    const response = await fetch("/api/storage/upload", {
      method: "POST",
      body: uploadData,
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Image upload failed");
    }

    return result.path;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form.title.trim()) {
      toast.error("Task title is required");
      return;
    }

    setSaving(true);

    try {
      const image = await uploadImage();

      const response = await fetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description || null,
          project_id: form.project_id || null,
          status_id: form.status_id || null,
          assigned_to: form.assigned_to || null,
          priority: form.priority,
          start_date: form.start_date || null,
          due_date: form.due_date || null,
          image: image || null,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update task");
      }

      toast.success("Task updated successfully");
      router.push(`/tasks/${taskId}`);
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to update task"
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Button
  variant="outline"
  size="icon"
  onClick={() => router.push(`/tasks/${taskId}`)}
>
  <ArrowLeft className="h-4 w-4" />
</Button>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Edit Task</h1>
          <p className="text-sm text-muted-foreground">
            Update task information and details.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="rounded-lg border border-border bg-card p-6">
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="title">Task Title *</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => updateField("title", e.target.value)}
                placeholder="Enter task title"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={form.description}
                onChange={(e) => updateField("description", e.target.value)}
                placeholder="Enter task description"
                rows={4}
              />
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="project_id">Project</Label>
                <select
                  id="project_id"
                  value={form.project_id}
                  onChange={(e) => updateField("project_id", e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">No project</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="status_id">Task Status</Label>
                <select
                  id="status_id"
                  value={form.status_id}
                  onChange={(e) => updateField("status_id", e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">No status</option>
                  {statuses.map((status) => (
                    <option key={status.id} value={status.id}>
                      {status.status_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="priority">Priority</Label>
                <select
                  id="priority"
                  value={form.priority}
                  onChange={(e) => updateField("priority", e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="assigned_to">Assigned To</Label>
                <select
                  id="assigned_to"
                  value={form.assigned_to}
                  onChange={(e) => updateField("assigned_to", e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Unassigned</option>
                  {users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.full_name?.trim() || user.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="start_date">Start Date</Label>
                <Input
                  id="start_date"
                  type="date"
                  value={form.start_date}
                  onChange={(e) => updateField("start_date", e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="due_date">Due Date</Label>
                <Input
                  id="due_date"
                  type="date"
                  value={form.due_date}
                  onChange={(e) => updateField("due_date", e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Task Image</Label>

              {imagePreview && (
                <div className="relative w-fit">
                  <img
                    src={imagePreview}
                    alt="Task preview"
                    className="h-32 w-32 rounded-md border border-border object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setImageFile(null);
                      setImagePreview("");
                      setForm((previous) => ({ ...previous, image: "" }));
                    }}
                    className="absolute -right-2 -top-2 rounded-full bg-destructive p-1 text-white"
                    aria-label="Remove image"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground hover:bg-muted/50">
                <Upload className="h-4 w-4" />
                Choose JPG, PNG or WEBP image (max 5 MB)
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleImageChange(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3">
         <Button
  type="button"
  variant="outline"
  onClick={() => router.push(`/tasks/${taskId}`)}
>
  Cancel
</Button>

          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}
